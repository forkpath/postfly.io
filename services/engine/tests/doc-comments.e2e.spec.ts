import { randomUUID } from 'node:crypto'
import type { NestExpressApplication } from '@nestjs/platform-express'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

import {
  assetBatchResSchema,
  DOC_COMMENT_BODY_MAX_LENGTH,
  docCommentThreadSchema,
  docSchema,
  listDocCommentThreadsResSchema
} from '@libs/asset-contract'
import { prisma } from '@libs/pg-dao'
import { createIdentity, createOrganization, responseCookie } from '@libs/testing-server'

import { createEngineApplication } from '~/application'

describe('@m1.2 Document comments over production HTTP and PostgreSQL', () => {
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
  const newDoc = async (title: string) => data(await request(route('/docs'), 'POST', { title }), docSchema, 201)
  const start = (docId: string, body: string, session = owner.cookie, id = randomUUID()) =>
    request(route(`/docs/${docId}/comments`), 'POST', { id, quote: 'the pagoda at dawn', body }, session)
  const list = async (docId: string, session = owner.cookie) =>
    data(await request(route(`/docs/${docId}/comments`), 'GET', undefined, session), listDocCommentThreadsResSchema)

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

  it('P-2.4 starts a thread, takes replies, resolves, reopens and deletes it', async () => {
    const doc = await newDoc('Comments')
    expect(await list(doc.id)).toEqual({ items: [] })

    const threadId = randomUUID()
    const started = await data(
      await start(doc.id, '  Is 7 a.m. early enough?  ', owner.cookie, threadId),
      docCommentThreadSchema,
      201
    )
    expect(started).toMatchObject({
      id: threadId,
      quote: 'the pagoda at dawn',
      status: 'open',
      detached: false,
      canResolve: true,
      canDelete: true
    })
    expect(started.comments).toHaveLength(1)
    expect(started.comments[0]).toMatchObject({ body: 'Is 7 a.m. early enough?', mine: true })
    expect(started.comments[0]?.author).toMatchObject({ id: owner.id })

    const replied = await data(
      await request(
        route(`/docs/${doc.id}/comments/${threadId}/replies`),
        'POST',
        { body: 'Sunrise is at 6:50.' },
        member.cookie
      ),
      docCommentThreadSchema,
      201
    )
    expect(replied.comments.map(comment => [comment.body, comment.mine])).toEqual([
      ['Is 7 a.m. early enough?', false],
      ['Sunrise is at 6:50.', true]
    ])

    const path = route(`/docs/${doc.id}/comments/${threadId}`)
    expect((await data(await request(path, 'PATCH', { status: 'resolved' }), docCommentThreadSchema)).status).toBe(
      'resolved'
    )
    const row = await prisma.docCommentThread.findUniqueOrThrow({ where: { id: threadId } })
    expect(row).toMatchObject({ status: 'resolved', resolvedBy: owner.id, organizationId: orgId, docId: doc.id })
    expect(row.resolvedAt).toBeInstanceOf(Date)
    expect((await data(await request(path, 'PATCH', { status: 'open' }), docCommentThreadSchema)).status).toBe('open')
    expect(await prisma.docCommentThread.findUniqueOrThrow({ where: { id: threadId } })).toMatchObject({
      resolvedBy: null,
      resolvedAt: null
    })

    // 列表按开始时间排列，每个线程带着全部评论。
    await start(doc.id, 'A second thread')
    const listed = await list(doc.id)
    expect(listed.items.map(thread => thread.comments.length)).toEqual([2, 1])

    expect((await request(path, 'DELETE')).status).toBe(204)
    expect((await list(doc.id)).items).toHaveLength(1)
    expect(await prisma.docComment.count({ where: { threadId } })).toBe(0)
    expect((await request(path, 'DELETE')).status).toBe(404)
    // 同一个 id 不能开两个线程。
    const taken = randomUUID()
    expect((await start(doc.id, 'First', owner.cookie, taken)).status).toBe(201)
    expect((await start(doc.id, 'Again', owner.cookie, taken)).status).toBe(409)
  })

  it('P-2.4 M1.2-A11 lets a viewer read and reply, but not start, resolve or delete threads', async () => {
    const doc = await newDoc('Read only')
    await data(await request(route(`/docs/${doc.id}`), 'PATCH', { workspaceRole: 'viewer' }), docSchema)
    const threadId = randomUUID()
    await data(await start(doc.id, 'From the owner', owner.cookie, threadId), docCommentThreadSchema, 201)

    expect((await start(doc.id, 'From a viewer', member.cookie)).status).toBe(403)
    const [seen] = (await list(doc.id, member.cookie)).items
    expect(seen).toMatchObject({ id: threadId, canResolve: false, canDelete: false })

    const path = route(`/docs/${doc.id}/comments/${threadId}`)
    expect((await request(`${path}/replies`, 'POST', { body: 'A viewer replies' }, member.cookie)).status).toBe(201)
    expect((await request(path, 'PATCH', { status: 'resolved' }, member.cookie)).status).toBe(403)
    expect((await request(path, 'DELETE', undefined, member.cookie)).status).toBe(403)

    // 被单独加为编辑者之后：可以开线程、解决任何线程，但只能删自己的。
    await data(await request(route(`/docs/${doc.id}/members/${member.id}`), 'PUT', { role: 'editor' }), docSchema)
    const own = randomUUID()
    expect((await start(doc.id, 'From an editor', member.cookie, own)).status).toBe(201)
    expect((await request(path, 'PATCH', { status: 'resolved' }, member.cookie)).status).toBe(200)
    expect((await request(path, 'DELETE', undefined, member.cookie)).status).toBe(403)
    expect((await request(route(`/docs/${doc.id}/comments/${own}`), 'DELETE', undefined, member.cookie)).status).toBe(
      204
    )
  })

  it('P-2.4 M1.2-A11 keeps comments inside their organization and their document', async () => {
    const doc = await newDoc('Private to org')
    const other = await newDoc('Another document')
    const threadId = randomUUID()
    await data(await start(doc.id, 'Private', owner.cookie, threadId), docCommentThreadSchema, 201)

    const calls = [
      ['', 'GET', undefined],
      ['', 'POST', { id: randomUUID(), quote: 'q', body: 'b' }],
      [`/${threadId}/replies`, 'POST', { body: 'b' }],
      [`/${threadId}`, 'PATCH', { status: 'resolved' }],
      [`/${threadId}`, 'DELETE', undefined]
    ] as const
    for (const [suffix, method, body] of calls) {
      const path = `/docs/${doc.id}/comments${suffix}`
      expect((await request(route(path), method, body, '')).status, `${method} ${path} signed out`).toBe(401)
      // 不是本组织成员。
      expect((await request(route(path), method, body, stranger.cookie)).status, `${method} ${path}`).toBe(403)
      // 用自己组织的路径去取别的组织的文档。
      expect(
        (await request(route(path, otherOrgId), method, body, stranger.cookie)).status,
        `${method} ${path} from the other organization`
      ).toBe(404)
    }
    // 线程 id 是对的，但挂在另一篇文档的路径下：查不到，也改不了。
    for (const [suffix, method, body] of calls.slice(2)) {
      const path = `/docs/${other.id}/comments${suffix}`
      expect((await request(route(path), method, body)).status, `${method} ${path}`).toBe(404)
    }
    expect((await list(other.id)).items).toEqual([])
    const [untouched] = (await list(doc.id)).items
    expect(untouched).toMatchObject({ id: threadId, status: 'open' })
    expect(untouched?.comments).toHaveLength(1)

    // 响应里没有租户字段。
    const raw = await (await request(route(`/docs/${doc.id}/comments`))).text()
    expect(raw).not.toContain('organizationId')
    expect(raw).not.toContain('authorId')

    // 彻底删除文档时，线程和评论一并删除。
    for (const type of ['trash', 'purge']) {
      await data(
        await request(route('/assets/batch'), 'POST', { ids: [doc.id], action: { type } }),
        assetBatchResSchema
      )
    }
    expect(await prisma.docCommentThread.count({ where: { docId: doc.id } })).toBe(0)
    expect(await prisma.docComment.count({ where: { threadId } })).toBe(0)
  })

  it('reads comments of a document in the trash but does not change them', async () => {
    const doc = await newDoc('Trashed')
    const threadId = randomUUID()
    await data(await start(doc.id, 'Before the trash', owner.cookie, threadId), docCommentThreadSchema, 201)
    await data(
      await request(route('/assets/batch'), 'POST', { ids: [doc.id], action: { type: 'trash' } }),
      assetBatchResSchema
    )
    expect((await list(doc.id)).items).toHaveLength(1)
    expect((await start(doc.id, 'After')).status).toBe(409)
    expect(
      (await request(route(`/docs/${doc.id}/comments/${threadId}/replies`), 'POST', { body: 'After' })).status
    ).toBe(409)
  })

  it('rejects malformed input', async () => {
    const doc = await newDoc('Validation')
    const path = route(`/docs/${doc.id}/comments`)
    const valid = { id: randomUUID(), quote: 'q', body: 'b' }
    for (const body of [
      { ...valid, id: 'not-a-uuid' },
      { ...valid, quote: '   ' },
      { ...valid, body: '' },
      { ...valid, body: 'x'.repeat(DOC_COMMENT_BODY_MAX_LENGTH + 1) },
      { ...valid, authorId: owner.id },
      { quote: 'q', body: 'b' }
    ]) {
      expect((await request(path, 'POST', body)).status, JSON.stringify(body).slice(0, 80)).toBe(400)
    }
    const thread = await data(await request(path, 'POST', valid), docCommentThreadSchema, 201)
    expect((await request(`${path}/${thread.id}/replies`, 'POST', { body: ' ' })).status).toBe(400)
    expect((await request(`${path}/${thread.id}`, 'PATCH', { status: 'closed' })).status).toBe(400)
    expect((await request(`${path}/not-a-uuid`, 'PATCH', { status: 'open' })).status).toBe(400)
  })
})
