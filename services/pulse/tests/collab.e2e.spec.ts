import { randomUUID } from 'node:crypto'
import type { INestApplication } from '@nestjs/common'
import type { DocRole, DocVersionEvent } from '@libs/asset-contract'

import { NestFactory } from '@nestjs/core'
import { WsAdapter } from '@nestjs/platform-ws'

import { AmqpConnection } from '@golevelup/nestjs-rabbitmq'
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import * as Y from 'yjs'

import { collabDocumentName, DOC_CHANGED_EVENT, DOC_MIME } from '@libs/asset-contract'
import { docJsonToState, docJsonToText, yDocToDocJson } from '@libs/doc-schema'
import { DocContentDao, DocSnapshotDao } from '@libs/mongo-dao'
import { prisma } from '@libs/pg-dao'
import { isEventEnvelopeV1, PLATFORM_EVENT_EXCHANGE } from '@libs/platform-contract'
import { collabTokenSecretFromEnvironment, createCollabTokenCodec } from '@libs/server-collab'
import { createIdentity, createOrganization } from '@libs/testing-server'

import { AppModule } from '~/app/app.module'
import { CollabGateway } from '~/app/collab.gateway'

interface Client {
  provider: HocuspocusProvider
  doc: Y.Doc
  failures: string[]
}

async function until(check: () => boolean | Promise<boolean>, what: string, timeoutMs = 8000) {
  const started = Date.now()
  while (!(await check())) {
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${what}`)
    await new Promise(resolve => setTimeout(resolve, 25))
  }
}

describe('@m1.2 Pulse /collab on two instances', () => {
  const apps: INestApplication[] = []
  const urls: string[] = []
  const clients: Client[] = []
  const codec = createCollabTokenCodec(collabTokenSecretFromEnvironment(process.env))
  let userId: string
  let organizationId: string
  /** Every doc.changed announced while the tests run, as the worker would receive them. */
  const announced: Array<{ docId: unknown; organizationId?: string; userId: string; messageId: unknown }> = []

  beforeAll(async () => {
    for (let index = 0; index < 2; index++) {
      const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false })
      apps.push(app)
      app.useWebSocketAdapter(new WsAdapter(app))
      await app.listen(0, '127.0.0.1')
      urls.push((await app.getUrl()).replace('http:', 'ws:') + '/collab')
    }
    const user = await createIdentity()
    userId = user.id
    organizationId = (await createOrganization(user.id)).id

    const channel = (apps[0] as INestApplication).get(AmqpConnection).channel
    const { queue } = await channel.assertQueue('', { exclusive: true, autoDelete: true })
    await channel.bindQueue(queue, PLATFORM_EVENT_EXCHANGE, DOC_CHANGED_EVENT)
    await channel.consume(
      queue,
      (message: { content: Buffer; properties: { messageId?: unknown } } | null) => {
        if (!message) return
        const envelope: unknown = JSON.parse(message.content.toString())
        if (!isEventEnvelopeV1(envelope)) return
        announced.push({
          docId: (envelope.payload as { docId?: unknown }).docId,
          organizationId: envelope.actor.organizationId,
          userId: envelope.actor.userId,
          messageId: message.properties.messageId
        })
      },
      { noAck: true }
    )
  })

  afterEach(async () => {
    for (const client of clients.splice(0)) {
      client.provider.destroy()
      client.provider.configuration.websocketProvider.destroy()
    }
    for (const app of apps) app.get(CollabGateway).resumeTraffic()
  })

  afterAll(async () => {
    for (const app of apps.reverse()) await app.close()
    await prisma.$disconnect()
  })

  async function newDocument(owner = userId, organization = organizationId): Promise<string> {
    const asset = await prisma.asset.create({
      data: {
        organizationId: organization,
        userId: owner,
        type: 'doc',
        title: 'Untitled',
        status: 'ready',
        mime: DOC_MIME,
        sizeBytes: 0n,
        doc: { create: { organizationId: organization } }
      }
    })
    return asset.id
  }

  function token(docId: string, role: DocRole, organization = organizationId) {
    return codec.sign({ docId, organizationId: organization, userId, role }, new Date()).token
  }

  function connect(instance: number, name: string, credential: string): Client {
    const doc = new Y.Doc()
    const client: Client = { doc, failures: [], provider: undefined as unknown as HocuspocusProvider }
    client.provider = new HocuspocusProvider({
      websocketProvider: new HocuspocusProviderWebsocket({
        url: urls[instance] as string,
        WebSocketPolyfill: WebSocket
      }),
      name,
      document: doc,
      token: credential,
      onAuthenticationFailed: ({ reason }) => client.failures.push(reason)
    })
    client.provider.attach()
    clients.push(client)
    return client
  }

  const text = (client: Client) => client.doc.getText('t').toString()

  function docOf(state: Uint8Array): Y.Doc {
    const doc = new Y.Doc()
    Y.applyUpdate(doc, state)
    return doc
  }

  async function storedText(docId: string): Promise<string | null> {
    const stored = await apps[0]?.get(DocContentDao).load(docId)
    if (!stored) return null
    const doc = new Y.Doc()
    Y.applyUpdate(doc, stored.state)
    return doc.getText('t').toString()
  }

  it('P-2.4 M1.2-A9 syncs two people connected to different instances and saves the text', async () => {
    const docId = await newDocument()
    const name = collabDocumentName(organizationId, docId)
    const a = connect(0, name, token(docId, 'owner'))
    const b = connect(1, name, token(docId, 'editor'))
    await until(() => a.provider.isSynced && b.provider.isSynced, 'both to sync')

    a.doc.getText('t').insert(0, 'from instance one')
    await until(() => text(b) === 'from instance one', 'the edit to cross instances')
    b.doc.getText('t').insert(0, 'two says hi, ')
    await until(() => text(a) === 'two says hi, from instance one', 'the reply to cross back')

    await until(async () => (await storedText(docId)) === 'two says hi, from instance one', 'the text to be saved')
    const row = await prisma.doc.findUniqueOrThrow({ where: { assetId: docId } })
    expect(row.contentUpdatedAt).not.toBeNull()

    // Each save is announced as doc.changed for the worker, naming the document and its organization.
    await until(() => announced.some(event => event.docId === docId), 'the save to be announced')
    const events = announced.filter(event => event.docId === docId)
    expect(events.every(event => event.organizationId === organizationId && event.userId === userId)).toBe(true)
    expect(new Set(events.map(event => event.messageId)).size).toBe(events.length)

    // Someone opening the document later, on either instance, gets the saved text.
    const late = connect(1, name, token(docId, 'viewer'))
    await until(() => text(late) === 'two says hi, from instance one', 'a late reader to load the text')
  })

  it('P-2.4 M1.2-A4 drops what a viewer writes, also across instances', async () => {
    const docId = await newDocument()
    const name = collabDocumentName(organizationId, docId)
    const editor = connect(0, name, token(docId, 'editor'))
    const viewer = connect(1, name, token(docId, 'viewer'))
    await until(() => editor.provider.isSynced && viewer.provider.isSynced, 'both to sync')

    viewer.doc.getText('t').insert(0, 'not allowed ')
    editor.doc.getText('t').insert(0, 'allowed')
    await until(() => text(viewer).includes('allowed'), 'the editor change to reach the viewer')
    expect(text(editor)).toBe('allowed')
    await until(async () => (await storedText(docId)) === 'allowed', 'only the editor text to be saved')
  })

  it('P-2.4 M1.2-A4 M1.2-A11 refuses a token from another organization, an expired one and no token', async () => {
    const docId = await newDocument()
    const name = collabDocumentName(organizationId, docId)
    const outsider = await createIdentity()
    const otherOrganizationId = (await createOrganization(outsider.id)).id
    const theirDocId = await newDocument(outsider.id, otherOrganizationId)

    // A valid token for their own document does not open ours, under either name.
    const theirs = token(theirDocId, 'owner', otherOrganizationId)
    const crossed = connect(0, name, theirs)
    await until(() => crossed.failures.length > 0, 'the cross-organization token to be refused')
    expect(crossed.failures[0]).toBe('wrong_document')
    const renamed = connect(0, collabDocumentName(otherOrganizationId, docId), theirs)
    await until(() => renamed.failures.length > 0, 'the renamed document to be refused')
    expect(renamed.failures[0]).toBe('wrong_document')

    const stale = codec.sign(
      { docId, organizationId, userId, role: 'editor' },
      new Date(Date.now() - 10 * 60 * 1000)
    ).token
    const expired = connect(1, name, stale)
    await until(() => expired.failures.length > 0, 'the expired token to be refused')
    expect(expired.failures[0]).toBe('expired')

    const anonymous = connect(1, name, 'no-token')
    await until(() => anonymous.failures.length > 0, 'the missing token to be refused')
    expect(anonymous.failures[0]).toBe('malformed')

    expect(await storedText(docId)).toBeNull()
  })

  it('P-2.4 M1.2-A5 M1.2-A11 saves a version, restores it for people on both instances, and keeps versions per organization', async () => {
    const docId = await newDocument()
    const name = collabDocumentName(organizationId, docId)
    const snapshots = (apps[0] as INestApplication).get(DocSnapshotDao)
    const a = connect(0, name, token(docId, 'owner'))
    const b = connect(1, name, token(docId, 'editor'))
    const viewer = connect(1, name, token(docId, 'viewer'))
    await until(() => a.provider.isSynced && b.provider.isSynced && viewer.provider.isSynced, 'all to sync')

    const events = new Map<Client, DocVersionEvent[]>([a, b, viewer].map(client => [client, []]))
    for (const [client, heard] of events) {
      client.provider.on('stateless', ({ payload }: { payload: string }) => heard.push(JSON.parse(payload)))
    }
    const ask = async (client: Client, request: Record<string, unknown>) => {
      const requestId = randomUUID()
      client.provider.sendStateless(JSON.stringify({ ...request, requestId }))
      const answer = () =>
        events.get(client)?.find(event => event.type === 'version.result' && event.requestId === requestId)
      await until(() => answer() !== undefined, `an answer to ${String(request['type'])}`)
      return answer() as Extract<DocVersionEvent, { type: 'version.result' }>
    }
    const rich = (client: Client) => docJsonToText(yDocToDocJson(client.doc))
    const paragraph = (line: string) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })

    // Real rich text, as the editor writes it.
    Y.applyUpdate(a.doc, docJsonToState({ type: 'doc', content: [paragraph('Plan A'), paragraph('Ship on Friday')] }))
    await until(() => rich(b) === 'Plan A\nShip on Friday', 'the text to reach the other instance')

    const saved = await ask(a, { type: 'version.save', label: 'Plan A' })
    expect(saved.ok).toBe(true)
    await until(
      () => (events.get(b) ?? []).some(event => event.type === 'version.changed'),
      'b to hear about the version'
    )

    // The text moves on after the version was saved.
    const second = b.doc.getXmlFragment('default').get(1) as Y.XmlElement
    ;(second.get(0) as Y.XmlText).insert(0, 'Maybe do not ')
    await until(() => rich(a) === 'Plan A\nMaybe do not Ship on Friday', 'the change to reach the first instance')

    // A viewer cannot restore; an editor on the other instance can, and everyone sees it.
    expect(await ask(viewer, { type: 'version.restore', snapshotId: saved.snapshotId })).toMatchObject({
      ok: false,
      error: 'read_only'
    })
    expect(await ask(b, { type: 'version.restore', snapshotId: saved.snapshotId })).toMatchObject({ ok: true })
    for (const client of [a, b, viewer]) {
      await until(() => rich(client) === 'Plan A\nShip on Friday', 'everyone to see the restored text')
    }
    await until(
      () => (events.get(a) ?? []).some(event => event.type === 'version.changed' && event.change === 'restored'),
      'the first instance to hear about the restore'
    )

    const kept = await snapshots.list(docId, 10)
    expect(kept.map(version => [version.kind, version.label, version.authorId, version.wordCount])).toEqual([
      ['rollback', null, userId, 8],
      ['manual', 'Plan A', userId, 5]
    ])
    expect(kept.every(version => version.organizationId === organizationId)).toBe(true)
    await until(async () => {
      const stored = await (apps[0] as INestApplication).get(DocContentDao).load(docId)
      return stored !== null && docJsonToText(yDocToDocJson(docOf(stored.state))) === 'Plan A\nShip on Friday'
    }, 'the restored text to be saved')

    // Another organization cannot restore our version into its own document.
    const outsider = await createIdentity()
    const otherOrganizationId = (await createOrganization(outsider.id)).id
    const theirDocId = await newDocument(outsider.id, otherOrganizationId)
    const them = connect(
      0,
      collabDocumentName(otherOrganizationId, theirDocId),
      token(theirDocId, 'owner', otherOrganizationId)
    )
    await until(() => them.provider.isSynced, 'the other organization to sync')
    events.set(them, [])
    them.provider.on('stateless', ({ payload }: { payload: string }) => events.get(them)?.push(JSON.parse(payload)))
    expect(await ask(them, { type: 'version.restore', snapshotId: saved.snapshotId })).toMatchObject({
      ok: false,
      error: 'not_found'
    })
    expect(await snapshots.list(theirDocId, 10)).toEqual([])
  })

  it('P-2.4 does not write text back for a document deleted during the session', async () => {
    const docId = await newDocument()
    const name = collabDocumentName(organizationId, docId)
    const a = connect(0, name, token(docId, 'owner'))
    await until(() => a.provider.isSynced, 'the client to sync')

    await prisma.asset.delete({ where: { id: docId } })
    a.doc.getText('t').insert(0, 'typed after the delete')
    const kept = await newDocument()
    const witness = connect(0, collabDocumentName(organizationId, kept), token(kept, 'owner'))
    await until(() => witness.provider.isSynced, 'the witness to sync')
    witness.doc.getText('t').insert(0, 'saved')
    await until(async () => (await storedText(kept)) === 'saved', 'a later save to finish')
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(await storedText(docId)).toBeNull()
  })

  it('P-2.4 refuses new connections while draining and takes them again afterwards', async () => {
    const docId = await newDocument()
    const name = collabDocumentName(organizationId, docId)
    apps[0]?.get(CollabGateway).beginDrain()
    const closed = await new Promise<number>(resolve => {
      const socket = new WebSocket(urls[0] as string)
      socket.addEventListener('close', event => resolve(event.code))
    })
    expect(closed).toBe(1012)

    apps[0]?.get(CollabGateway).resumeTraffic()
    const a = connect(0, name, token(docId, 'owner'))
    await until(() => a.provider.isSynced, 'the client to sync after draining ended')
  })
})
