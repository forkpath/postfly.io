import type { INestApplication } from '@nestjs/common'

import { NestFactory } from '@nestjs/core'
import { WsAdapter } from '@nestjs/platform-ws'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { collabDocumentName, DOC_MIME } from '@libs/asset-contract'
import { prisma } from '@libs/pg-dao'
import { collabTokenSecretFromEnvironment, createCollabTokenCodec } from '@libs/server-collab'
import { createIdentity, createOrganization } from '@libs/testing-server'

import { AppModule } from '~/app/app.module'

import { runCollabLoad } from './collab-load'

/** The acceptance bar: an edit is on the other people's screens within this long, 95 times in 100. */
const P95_LIMIT_MS = 300
const CONNECTIONS = 20
const ROUNDS = 15
/** Each connection makes an edit this often: about four a second, a fast typist's bursts. */
const INTERVAL_MS = 250

describe('@m1.2 Pulse /collab under load', () => {
  const apps: INestApplication[] = []
  const urls: string[] = []
  const codec = createCollabTokenCodec(collabTokenSecretFromEnvironment(process.env))
  let userId: string
  let organizationId: string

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
  })

  afterAll(async () => {
    for (const app of apps.reverse()) await app.close()
    await prisma.$disconnect()
  })

  async function newDocument(): Promise<string> {
    const asset = await prisma.asset.create({
      data: {
        organizationId,
        userId,
        type: 'doc',
        title: 'Load',
        status: 'ready',
        mime: DOC_MIME,
        sizeBytes: 0n,
        doc: { create: { organizationId } }
      }
    })
    return asset.id
  }

  const run = async (endpoints: string[]) => {
    const docId = await newDocument()
    const token = codec.sign({ docId, organizationId, userId, role: 'editor' }, new Date()).token
    return runCollabLoad({
      urls: endpoints,
      documentName: collabDocumentName(organizationId, docId),
      token: () => token,
      connections: CONNECTIONS,
      rounds: ROUNDS,
      intervalMs: INTERVAL_MS
    })
  }

  it('P-2.4 M1.2-A8 shows an edit to the other 19 people within 300 ms at the 95th percentile', async () => {
    const result = await run([urls[0] as string])
    console.info('collab load, one instance:', JSON.stringify(result))
    expect(result.missing).toBe(0)
    expect(result.samples).toBe(CONNECTIONS * ROUNDS * (CONNECTIONS - 1))
    expect(result.converged).toBe(true)
    expect(result.p95).toBeLessThanOrEqual(P95_LIMIT_MS)
  }, 60_000)

  it('P-2.4 M1.2-A8 M1.2-A9 keeps to the same bar with the 20 people spread over two instances', async () => {
    const result = await run(urls)
    console.info('collab load, two instances:', JSON.stringify(result))
    expect(result.missing).toBe(0)
    expect(result.converged).toBe(true)
    expect(result.p95).toBeLessThanOrEqual(P95_LIMIT_MS)
  }, 60_000)
})
