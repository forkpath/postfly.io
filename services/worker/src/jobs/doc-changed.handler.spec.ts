import type { DocContentDao, StoredDocContent } from '@libs/mongo-dao'
import type { PrismaService } from '@libs/pg-dao'
import type { EventEnvelopeV1 } from '@libs/platform-contract'

import { describe, expect, it, vi } from 'vitest'

import { DOC_CHANGED_EVENT } from '@libs/asset-contract'
import { docJsonToState } from '@libs/doc-schema'

import { PlatformHandlerRegistry } from '~/app/platform-handler.registry'

import { DocChangedHandler } from './doc-changed.handler'

// The handler only needs the clients' shape; the real modules open database connections on import.
vi.mock('@libs/pg-dao', () => ({ PrismaService: class {} }))
vi.mock('@libs/mongo-dao', () => ({ DocContentDao: class {} }))

const now = new Date('2026-12-18T12:00:00.000Z')
const DOC_ID = '3f0d7c1e-6a51-4f0e-9a7e-2d3f6b8c9a10'
const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const stateOf = (...lines: string[]) => docJsonToState({ type: 'doc', content: lines.map(paragraph) })
const THREAD_A = '11111111-1111-4111-8111-111111111111'
const THREAD_B = '22222222-2222-4222-8222-222222222222'
const commented = (text: string, threadId: string) => ({
  type: 'paragraph',
  content: [{ type: 'text', text, marks: [{ type: 'comment', attrs: { threadId } }] }]
})

const envelope = (payload: unknown, organizationId: string | undefined = 'org-1'): EventEnvelopeV1<unknown> => ({
  id: 'message-1',
  type: DOC_CHANGED_EVENT,
  version: 1,
  occurredAt: now.toISOString(),
  correlationId: 'correlation-1',
  actor: { userId: 'user-1', organizationId },
  payload
})

/** One stored document and one doc row, with the same conditions the real stores apply. */
interface ThreadRow {
  id: string
  organizationId: string
  detachedAt: Date | null
}
interface ThreadUpdate {
  where: { organizationId: string; detachedAt: null | { not: null }; id: { in?: string[]; notIn?: string[] } }
  data: { detachedAt: Date | null }
}

function harness(
  content: Partial<StoredDocContent> | null,
  doc: { organizationId: string; wordCount: number } | null,
  threads: ThreadRow[] = []
) {
  const stored: StoredDocContent | null = content && {
    docId: DOC_ID,
    organizationId: 'org-1',
    state: stateOf('Hello world'),
    version: 3,
    updatedAt: now,
    text: null,
    ...content
  }
  const contents = {
    load: vi.fn(async () => stored && { ...stored }),
    setText: vi.fn(async (input: { version: number; text: string }) => {
      if (!stored || stored.version !== input.version) return false
      stored.text = input.text
      return true
    })
  }
  const owns = (where: { organizationId: string }) => doc !== null && doc.organizationId === where.organizationId
  const touched: Date[] = []
  const prisma = {
    doc: {
      findFirst: vi.fn(async ({ where }: { where: { organizationId: string } }) =>
        doc && owns(where) ? { wordCount: doc.wordCount } : null
      ),
      updateMany: vi.fn(({ where, data }: { where: { organizationId: string }; data: { wordCount: number } }) => () => {
        if (doc && owns(where)) doc.wordCount = data.wordCount
      })
    },
    asset: {
      updateMany: vi.fn(({ where, data }: { where: { organizationId: string }; data: { updatedAt: Date } }) => () => {
        if (owns(where)) touched.push(data.updatedAt)
      })
    },
    docCommentThread: {
      updateMany: vi.fn(({ where, data }: ThreadUpdate) => () => {
        for (const thread of threads) {
          const listed = (where.id.in ?? where.id.notIn ?? []).includes(thread.id)
          const picked = where.id.in ? listed : !listed
          const attached = thread.detachedAt === null
          if (thread.organizationId === where.organizationId && picked && attached === (where.detachedAt === null)) {
            thread.detachedAt = data.detachedAt
          }
        }
      })
    },
    $transaction: vi.fn(async (steps: Array<() => void>) => steps.forEach(step => step()))
  }
  const registry = new PlatformHandlerRegistry()
  const handler = new DocChangedHandler(
    prisma as unknown as PrismaService,
    contents as unknown as DocContentDao,
    registry
  )
  return { handler, registry, contents, prisma, touched, stored, doc, threads }
}

describe('@m1.2 DocChangedHandler', () => {
  it('derives text and word count from the stored state and moves the asset forward for the indexer', async () => {
    const h = harness({ state: stateOf('Hello world', '你好，世界') }, { organizationId: 'org-1', wordCount: 0 })
    expect(await h.handler.handle(envelope({ docId: DOC_ID }), now)).toBe('updated')
    expect(h.stored?.text).toBe('Hello world\n你好，世界')
    expect(h.doc?.wordCount).toBe(6)
    expect(h.touched).toEqual([now])
  })

  it('@m1.2-A12 changes nothing when the same message, or a later one for the same text, is handled again', async () => {
    const h = harness({}, { organizationId: 'org-1', wordCount: 0 })
    expect(await h.handler.handle(envelope({ docId: DOC_ID }), now)).toBe('updated')
    expect(await h.handler.handle(envelope({ docId: DOC_ID }), new Date(now.getTime() + 1000))).toBe('unchanged')
    expect(h.doc?.wordCount).toBe(2)
    expect(h.touched).toEqual([now])
    expect(h.contents.setText).toHaveBeenCalledOnce()
  })

  it('M1.2-A10 records a thread as detached once its marked text is gone, and attached again when it is back', async () => {
    const threads = [
      { id: THREAD_A, organizationId: 'org-1', detachedAt: null },
      { id: THREAD_B, organizationId: 'org-1', detachedAt: null },
      // 另一个组织里同一个 id 的线程：不受影响。
      { id: THREAD_B, organizationId: 'org-2', detachedAt: null }
    ]
    const withOnlyA = docJsonToState({ type: 'doc', content: [commented('Kept', THREAD_A), paragraph('Plain')] })
    const h = harness({ state: withOnlyA }, { organizationId: 'org-1', wordCount: 0 }, threads)
    expect(await h.handler.handle(envelope({ docId: DOC_ID }), now)).toBe('updated')
    expect(threads.map(thread => thread.detachedAt)).toEqual([null, now, null])

    // 同一条消息再处理一次：正文没变，线程状态也不变。
    const later = new Date(now.getTime() + 1000)
    expect(await h.handler.handle(envelope({ docId: DOC_ID }), later)).toBe('unchanged')
    expect(threads.map(thread => thread.detachedAt)).toEqual([null, now, null])

    // 撤销或恢复版本之后标记回来了：重新挂上；这次是 A 的文字没了。
    const withOnlyB = docJsonToState({ type: 'doc', content: [paragraph('Kept'), commented('Plain', THREAD_B)] })
    const back = harness({ state: withOnlyB, text: 'Kept\nPlain' }, { organizationId: 'org-1', wordCount: 2 }, threads)
    expect(await back.handler.handle(envelope({ docId: DOC_ID }), later)).toBe('unchanged')
    expect(threads.map(thread => thread.detachedAt)).toEqual([later, null, null])
    expect(back.touched).toEqual([])
  })

  it('is registered for doc.changed version 1', async () => {
    const h = harness({}, { organizationId: 'org-1', wordCount: 0 })
    const registered = h.registry.resolve(DOC_CHANGED_EVENT, 1)
    await registered?.(envelope({ docId: DOC_ID }), { attempt: 1, maxAttempts: 5 })
    expect(h.doc?.wordCount).toBe(2)
  })

  it('leaves a document saved again in the meantime to the message of that save', async () => {
    const h = harness({}, { organizationId: 'org-1', wordCount: 0 })
    h.contents.setText.mockResolvedValueOnce(false)
    expect(await h.handler.handle(envelope({ docId: DOC_ID }), now)).toBe('superseded')
    expect(h.doc?.wordCount).toBe(0)
    expect(h.touched).toEqual([])
  })

  it('touches nothing for a deleted document or one of another organization', async () => {
    const gone = harness(null, null)
    expect(await gone.handler.handle(envelope({ docId: DOC_ID }), now)).toBe('missing')

    const foreignText = harness({ organizationId: 'org-2' }, { organizationId: 'org-2', wordCount: 0 })
    expect(await foreignText.handler.handle(envelope({ docId: DOC_ID }), now)).toBe('missing')
    expect(foreignText.contents.setText).not.toHaveBeenCalled()
    expect(foreignText.doc?.wordCount).toBe(0)

    const foreignRow = harness({}, { organizationId: 'org-2', wordCount: 0 })
    expect(await foreignRow.handler.handle(envelope({ docId: DOC_ID }), now)).toBe('missing')
    expect(foreignRow.contents.setText).not.toHaveBeenCalled()
  })

  it('refuses a message without a document id or an organization', async () => {
    const h = harness({}, { organizationId: 'org-1', wordCount: 0 })
    await expect(h.handler.handle(envelope({}), now)).rejects.toThrow('doc.changed payload is invalid')
    await expect(h.handler.handle(envelope({ docId: DOC_ID }, ''), now)).rejects.toThrow('payload is invalid')
    expect(h.contents.load).not.toHaveBeenCalled()
  })
})
