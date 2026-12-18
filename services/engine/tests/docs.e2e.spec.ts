import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

import {
  assetBatchResSchema,
  assetDetailSchema,
  COLLAB_TOKEN_TTL_SECONDS,
  collabTokenSchema,
  DOC_IMPORT_MAX_LENGTH,
  DOC_MIME,
  docSchema,
  listAssetsResSchema,
  listDocSnapshotsResSchema
} from '@libs/asset-contract'
import { docJsonToText, docStateToJson } from '@libs/doc-schema'
import { DocContentDao, DocSnapshotDao } from '@libs/mongo-dao'
import { prisma } from '@libs/pg-dao'
import { collabTokenSecretFromEnvironment, createCollabTokenCodec } from '@libs/server-collab'
import { createIdentity, createOrganization, responseCookie } from '@libs/testing-server'

import { createEngineApplication } from '~/application'

describe('@m1.2 Documents over production HTTP and PostgreSQL', () => {
  let app: NestExpressApplication
  let baseURL: string

  let owner: { id: string; cookie: string }
  let member: { id: string; cookie: string }
  let stranger: { id: string; cookie: string }
  let orgId: string
  let otherOrgId: string

  const route = (path: string, organizationId = orgId) =>
    `/api/v1/organizations/${encodeURIComponent(organizationId)}${path}`

  async function request(path: string, method = 'GET', body?: unknown, session = owner.cookie) {
    return fetch(baseURL + path, {
      method,
      headers: { cookie: session, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  }
  async function data<TSchema extends z.ZodTypeAny>(response: Response, schema: TSchema, status = 200) {
    const text = await response.text()
    expect(response.status, text).toBe(status)
    const body = z.object({ code: z.literal(0), data: z.unknown() }).parse(JSON.parse(text))
    return schema.parse(body.data) as z.infer<TSchema>
  }
  async function signIn() {
    const identity = await createIdentity('user')
    const response = await fetch(baseURL + '/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: identity.email, password: identity.password })
    })
    return { id: identity.id, cookie: responseCookie(response) }
  }

  beforeAll(async () => {
    app = await createEngineApplication()
    await app.listen(0, '127.0.0.1')
    baseURL = await app.getUrl()
    owner = await signIn()
    member = await signIn()
    stranger = await signIn()
    orgId = (await createOrganization(owner.id)).id
    otherOrgId = (await createOrganization(stranger.id)).id
    await prisma.member.create({
      data: { id: randomUUID(), userId: member.id, organizationId: orgId, role: 'member', createdAt: new Date() }
    })
  })

  afterAll(async () => {
    await app?.close()
    await prisma.$disconnect()
  })

  it('P-2.4 creates a document that shows in the library like any other asset', async () => {
    const created = await data(await request(route('/docs'), 'POST', { title: 'Launch plan' }), docSchema, 201)
    expect(created).toMatchObject({ title: 'Launch plan', role: 'owner', workspaceRole: 'editor', wordCount: 0 })
    expect(created.members.map(entry => [entry.userId, entry.role])).toEqual([[owner.id, 'owner']])

    const asset = await data(await request(route(`/assets/${created.id}`)), assetDetailSchema)
    expect(asset).toMatchObject({ type: 'doc', mime: DOC_MIME, status: 'ready', sizeBytes: 0, title: 'Launch plan' })
    expect(asset.versions).toEqual([])

    const listed = await data(await request(route('/assets?types=doc&q=Launch')), listAssetsResSchema)
    expect(listed.items.map(item => item.id)).toContain(created.id)

    const untitled = await data(await request(route('/docs'), 'POST', {}), docSchema, 201)
    expect(untitled.title).toBe('Untitled')
  })

  it('P-2.4 lets the owner decide who may edit, and gives each person the stronger of their roles', async () => {
    const doc = await data(await request(route('/docs'), 'POST', { title: 'Roles' }), docSchema, 201)
    const asMember = async () =>
      (await data(await request(route(`/docs/${doc.id}`), 'GET', undefined, member.cookie), docSchema)).role

    expect(await asMember()).toBe('editor')

    await data(await request(route(`/docs/${doc.id}`), 'PATCH', { workspaceRole: 'viewer' }), docSchema)
    expect(await asMember()).toBe('viewer')

    const shared = await data(
      await request(route(`/docs/${doc.id}/members/${member.id}`), 'PUT', { role: 'editor' }),
      docSchema
    )
    expect(shared.members.map(entry => [entry.userId, entry.role])).toEqual([
      [owner.id, 'owner'],
      [member.id, 'editor']
    ])
    expect(await asMember()).toBe('editor')

    await data(await request(route(`/docs/${doc.id}/members/${member.id}`), 'DELETE'), docSchema)
    expect(await asMember()).toBe('viewer')

    // 只有文档所有者能改权限；所有者的角色不能改也不能移除；只能加本组织的人。
    for (const [path, method, body] of [
      [`/docs/${doc.id}`, 'PATCH', { workspaceRole: 'editor' }],
      [`/docs/${doc.id}/members/${member.id}`, 'PUT', { role: 'editor' }],
      [`/docs/${doc.id}/members/${owner.id}`, 'DELETE', undefined]
    ] as const) {
      expect((await request(route(path), method, body, member.cookie)).status).toBe(403)
    }
    expect((await request(route(`/docs/${doc.id}/members/${owner.id}`), 'PUT', { role: 'viewer' })).status).toBe(409)
    expect((await request(route(`/docs/${doc.id}/members/${owner.id}`), 'DELETE')).status).toBe(409)
    expect((await request(route(`/docs/${doc.id}/members/${stranger.id}`), 'PUT', { role: 'viewer' })).status).toBe(400)
    expect((await request(route(`/docs/${doc.id}/members/${member.id}`), 'PUT', { role: 'owner' })).status).toBe(400)
  })

  it('P-2.4 issues a five-minute collaboration token that carries the role held at that moment', async () => {
    const doc = await data(await request(route('/docs'), 'POST', { title: 'Token' }), docSchema, 201)
    await data(await request(route(`/docs/${doc.id}`), 'PATCH', { workspaceRole: 'viewer' }), docSchema)
    const codec = createCollabTokenCodec(collabTokenSecretFromEnvironment(process.env))

    const before = Date.now()
    const mine = await data(await request(route(`/docs/${doc.id}/collab-token`), 'POST'), collabTokenSchema)
    expect(mine).toMatchObject({ role: 'owner', documentName: `doc:${orgId}:${doc.id}`, user: { id: owner.id } })
    const ttl = new Date(mine.expiresAt).getTime() - before
    expect(ttl).toBeGreaterThan((COLLAB_TOKEN_TTL_SECONDS - 5) * 1000)
    expect(ttl).toBeLessThanOrEqual((COLLAB_TOKEN_TTL_SECONDS + 5) * 1000)
    expect(codec.verify(mine.token, new Date())).toMatchObject({
      ok: true,
      claims: { docId: doc.id, organizationId: orgId, userId: owner.id, role: 'owner' }
    })

    const theirs = await data(
      await request(route(`/docs/${doc.id}/collab-token`), 'POST', undefined, member.cookie),
      collabTokenSchema
    )
    expect(theirs).toMatchObject({ role: 'viewer', user: { id: member.id } })
    expect(codec.verify(theirs.token, new Date())).toMatchObject({
      ok: true,
      claims: { userId: member.id, role: 'viewer' }
    })

    // 进了回收站的文档不再发放令牌，恢复后可以。
    await data(
      await request(route('/assets/batch'), 'POST', { ids: [doc.id], action: { type: 'trash' } }),
      assetBatchResSchema
    )
    expect((await request(route(`/docs/${doc.id}/collab-token`), 'POST')).status).toBe(409)
    await data(
      await request(route('/assets/batch'), 'POST', { ids: [doc.id], action: { type: 'restore' } }),
      assetBatchResSchema
    )
    expect((await request(route(`/docs/${doc.id}/collab-token`), 'POST')).status).toBe(200)
  })

  it('P-2.4 keeps documents, members and tokens inside their organization', async () => {
    const doc = await data(await request(route('/docs'), 'POST', { title: 'Private to org' }), docSchema, 201)

    // 没登录、不是本组织成员：一律拒绝。
    expect((await request(route('/docs'), 'POST', {}, '')).status).toBe(401)
    for (const [path, method, body] of [
      ['/docs', 'POST', {}],
      [`/docs/${doc.id}`, 'GET', undefined],
      [`/docs/${doc.id}`, 'PATCH', { workspaceRole: 'viewer' }],
      [`/docs/${doc.id}/members/${stranger.id}`, 'PUT', { role: 'editor' }],
      [`/docs/${doc.id}/collab-token`, 'POST', undefined]
    ] as const) {
      expect((await request(route(path), method, body, stranger.cookie)).status, `${method} ${path}`).toBe(403)
    }
    // 用自己组织的路径去取别的组织的文档：查不到。
    for (const [path, method, body] of [
      [`/docs/${doc.id}`, 'GET', undefined],
      [`/docs/${doc.id}`, 'PATCH', { workspaceRole: 'viewer' }],
      [`/docs/${doc.id}/members/${stranger.id}`, 'PUT', { role: 'editor' }],
      [`/docs/${doc.id}/members/${owner.id}`, 'DELETE', undefined],
      [`/docs/${doc.id}/collab-token`, 'POST', undefined]
    ] as const) {
      const response = await request(route(path, otherOrgId), method, body, stranger.cookie)
      expect(response.status, `${method} ${path}`).toBe(404)
    }
    const untouched = await data(await request(route(`/docs/${doc.id}`)), docSchema)
    expect(untouched).toMatchObject({ workspaceRole: 'editor' })
    expect(untouched.members).toHaveLength(1)

    // 彻底删除资产时，文档和成员记录一并删除，正文与保存过的版本也不留。
    const contents = app.get(DocContentDao)
    const snapshots = app.get(DocSnapshotDao)
    await contents.store({ docId: doc.id, organizationId: orgId, state: new Uint8Array([1, 2, 3]), now: new Date() })
    await snapshots.create({
      id: randomUUID(),
      docId: doc.id,
      organizationId: orgId,
      state: new Uint8Array([1, 2, 3]),
      kind: 'manual',
      authorId: owner.id,
      label: null,
      wordCount: 0,
      createdAt: new Date()
    })
    await data(
      await request(route('/assets/batch'), 'POST', { ids: [doc.id], action: { type: 'trash' } }),
      assetBatchResSchema
    )
    await data(
      await request(route('/assets/batch'), 'POST', { ids: [doc.id], action: { type: 'purge' } }),
      assetBatchResSchema
    )
    expect((await request(route(`/docs/${doc.id}`))).status).toBe(404)
    expect(await prisma.doc.count({ where: { assetId: doc.id } })).toBe(0)
    expect(await prisma.docMember.count({ where: { docId: doc.id } })).toBe(0)
    expect(await contents.load(doc.id)).toBeNull()
    expect(await snapshots.list(doc.id, 10)).toEqual([])
  })

  it('P-2.4 M1.2-A5 M1.2-A11 lists the saved versions of a document, newest first, only inside its organization', async () => {
    const doc = await data(await request(route('/docs'), 'POST', { title: 'History' }), docSchema, 201)
    await data(await request(route(`/docs/${doc.id}`), 'PATCH', { workspaceRole: 'viewer' }), docSchema)
    expect(await data(await request(route(`/docs/${doc.id}/versions`)), listDocSnapshotsResSchema)).toEqual({
      items: []
    })

    const snapshots = app.get(DocSnapshotDao)
    const version = (kind: 'manual' | 'auto', minutes: number, organizationId = orgId) => ({
      id: randomUUID(),
      docId: doc.id,
      organizationId,
      state: new Uint8Array([1, 2, 3]),
      kind,
      authorId: kind === 'manual' ? owner.id : null,
      label: kind === 'manual' ? 'First draft' : null,
      wordCount: minutes,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, minutes))
    })
    const first = version('manual', 1)
    const second = version('auto', 2)
    // 一条写着别的组织的版本：永远不会被列出来。
    const foreign = version('manual', 3, otherOrgId)
    for (const entry of [first, second, foreign]) await snapshots.create(entry)

    // 只读成员也能看历史；响应里没有正文状态，也没有组织字段。
    const response = await request(route(`/docs/${doc.id}/versions`), 'GET', undefined, member.cookie)
    const raw = await response.clone().text()
    const listed = await data(response, listDocSnapshotsResSchema)
    expect(listed.items).toEqual([
      { id: second.id, kind: 'auto', label: null, author: null, wordCount: 2, createdAt: '2026-01-01T00:02:00.000Z' },
      {
        id: first.id,
        kind: 'manual',
        label: 'First draft',
        author: expect.objectContaining({ id: owner.id }),
        wordCount: 1,
        createdAt: '2026-01-01T00:01:00.000Z'
      }
    ])
    expect(raw).not.toContain('organizationId')
    expect(raw).not.toContain('state')

    expect((await request(route(`/docs/${doc.id}/versions`), 'GET', undefined, '')).status).toBe(401)
    expect((await request(route(`/docs/${doc.id}/versions`), 'GET', undefined, stranger.cookie)).status).toBe(403)
    expect(
      (await request(route(`/docs/${doc.id}/versions`, otherOrgId), 'GET', undefined, stranger.cookie)).status
    ).toBe(404)
    expect((await request(route('/docs/not-a-uuid/versions'))).status).toBe(400)
  })

  it('C-2.2 M1.2-A6 imports a Markdown file as a document with its structure, inside the organization', async () => {
    const content = [
      '# Kyoto in 3 days',
      'See [the map](https://example.com/map).',
      '- temples\n- food',
      '| Place | Opens |\n| --- | --- |\n| Kiyomizu-dera | 6:00 |',
      '```ts\nconst days = 3\n```',
      '<script>alert(1)</script>'
    ].join('\n\n')
    const doc = await data(
      await request(route('/docs/import'), 'POST', { format: 'markdown', content, title: 'Kyoto' }),
      docSchema,
      201
    )
    expect(doc).toMatchObject({ title: 'Kyoto', role: 'owner' })
    const stored = await app.get(DocContentDao).load(doc.id)
    expect(stored?.organizationId).toBe(orgId)
    const json = docStateToJson(stored?.state ?? new Uint8Array())
    expect(json.content?.map(node => node.type)).toEqual(['heading', 'paragraph', 'bulletList', 'table', 'codeBlock'])
    expect(JSON.stringify(json)).toContain('https://example.com/map')
    expect(JSON.stringify(json)).not.toContain('alert')
    // 它就是一篇普通文档：资产库里看得到，别的组织看不到。
    expect((await data(await request(route(`/docs/${doc.id}`)), docSchema)).id).toBe(doc.id)
    expect((await request(route(`/docs/${doc.id}`, otherOrgId), 'GET', undefined, stranger.cookie)).status).toBe(404)

    // 纯文本和 HTML 也能导入；没有标题时用默认标题。
    const plain = await data(
      await request(route('/docs/import'), 'POST', { format: 'text', content: 'one\n\ntwo' }, member.cookie),
      docSchema,
      201
    )
    expect(plain.role).toBe('owner')
    const html = await data(
      await request(route('/docs/import'), 'POST', { format: 'html', content: '<h2>Notes</h2><p>hello</p>' }),
      docSchema,
      201
    )
    expect(docJsonToText(docStateToJson((await app.get(DocContentDao).load(html.id))?.state ?? new Uint8Array()))).toBe(
      'Notes\nhello'
    )

    // 比默认请求体上限大的文件也收；超过导入上限的不收。
    const large = 'word '.repeat(60_000)
    expect((await request(route('/docs/import'), 'POST', { format: 'text', content: large })).status).toBe(201)
    const tooLarge = 'x'.repeat(DOC_IMPORT_MAX_LENGTH + 1)
    expect((await request(route('/docs/import'), 'POST', { format: 'text', content: tooLarge })).status).toBe(400)

    expect((await request(route('/docs/import'), 'POST', { format: 'docx', content: 'x' })).status).toBe(400)
    expect((await request(route('/docs/import'), 'POST', { format: 'text' })).status).toBe(400)
    expect((await request(route('/docs/import'), 'POST', { format: 'text', content: 'x' }, '')).status).toBe(401)
    expect(
      (await request(route('/docs/import'), 'POST', { format: 'text', content: 'x' }, stranger.cookie)).status
    ).toBe(403)
    const before = await prisma.asset.count({ where: { organizationId: orgId } })
    expect(
      (await request(route('/docs/import'), 'POST', { format: 'text', content: 'x', projectId: randomUUID() })).status
    ).toBe(400)
    expect(await prisma.asset.count({ where: { organizationId: orgId } })).toBe(before)
  })

  it('rejects malformed input', async () => {
    expect((await request(route('/docs'), 'POST', { title: '' })).status).toBe(400)
    expect((await request(route('/docs'), 'POST', { ownerId: owner.id })).status).toBe(400)
    expect((await request(route('/docs'), 'POST', { projectId: randomUUID() })).status).toBe(400)
    expect((await request(route('/docs/not-a-uuid'))).status).toBe(400)
  })
})
