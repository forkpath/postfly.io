import type { DocView } from './doc.use-cases'
import type { DocImportReader } from '~/domain/content/content.ports'

import { describe, expect, it, vi } from 'vitest'

import { docJsonToState, docStateToJson } from '@libs/doc-schema'
import { importToDocJson } from '@libs/doc-schema/server'

import { ContentError } from '~/domain/content/content.error'

import { DocImportUseCases } from './doc-import.use-cases'

const SCOPE = { userId: 'user-1', organizationId: 'org-1' }
const DOC_ID = '11111111-1111-4111-8111-111111111111'
const NOW = new Date('2026-12-18T10:00:00.000Z')
const reader: DocImportReader = { read: (format, content) => docJsonToState(importToDocJson(format, content)) }

function harness() {
  const order: string[] = []
  const seeded = new Map<string, { organizationId: string; state: Uint8Array; now: Date }>()
  const docs = {
    create: vi.fn(async (_scope: typeof SCOPE, input: { title?: string }, prepare?: (id: string) => Promise<void>) => {
      await prepare?.(DOC_ID)
      order.push('create')
      return { asset: { id: DOC_ID, title: input.title } } as unknown as DocView
    })
  }
  const text = {
    seed: vi.fn(async ({ docId, ...rest }: { docId: string; organizationId: string; state: Uint8Array; now: Date }) => {
      order.push('seed')
      seeded.set(docId, rest)
    }),
    removeAll: vi.fn(async (ids: string[]) => {
      for (const id of ids) seeded.delete(id)
    })
  }
  const events = {
    docChanged: vi.fn(async () => {
      order.push('announce')
    })
  }
  const unannounced = vi.fn()
  const useCases = new DocImportUseCases(docs, reader, text, events, () => NOW, unannounced)
  return { useCases, docs, text, events, unannounced, order, seeded }
}

describe('@m1.2 C-2.2 importing a file as a document', () => {
  it('M1.2-A6 stores the text before the document exists, then asks for it to be indexed', async () => {
    const { useCases, docs, events, order, seeded } = harness()
    const view = await useCases.import(SCOPE, {
      format: 'markdown',
      content: '# Kyoto\n\n- temples\n- food\n',
      title: 'Kyoto',
      projectId: null
    })
    expect(view.asset.id).toBe(DOC_ID)
    expect(order).toEqual(['seed', 'create', 'announce'])
    expect(docs.create).toHaveBeenCalledWith(SCOPE, { title: 'Kyoto', projectId: null }, expect.any(Function))
    const stored = seeded.get(DOC_ID)
    expect(stored).toMatchObject({ organizationId: 'org-1', now: NOW })
    expect(docStateToJson(stored?.state ?? new Uint8Array()).content?.map(node => node.type)).toEqual([
      'heading',
      'bulletList'
    ])
    expect(events.docChanged).toHaveBeenCalledWith({ ...SCOPE, correlationId: '' }, DOC_ID)
  })

  it('removes the stored text again when the document could not be created', async () => {
    const { useCases, docs, events, seeded } = harness()
    docs.create.mockImplementationOnce(async (_scope, _input, prepare) => {
      await prepare?.(DOC_ID)
      throw new ContentError('invalid', 'unknown_project_or_tag')
    })
    await expect(useCases.import(SCOPE, { format: 'text', content: 'hello' })).rejects.toMatchObject({
      reason: 'unknown_project_or_tag'
    })
    expect(seeded.size).toBe(0)
    expect(events.docChanged).not.toHaveBeenCalled()
  })

  it('stores nothing when the person may not create documents', async () => {
    const { useCases, docs, text } = harness()
    docs.create.mockRejectedValueOnce(new ContentError('forbidden'))
    await expect(useCases.import(SCOPE, { format: 'text', content: 'hello' })).rejects.toMatchObject({
      code: 'forbidden'
    })
    expect(text.seed).not.toHaveBeenCalled()
    expect(text.removeAll).not.toHaveBeenCalled()
  })

  it('still returns the document when indexing could not be requested', async () => {
    const { useCases, events, unannounced } = harness()
    const failure = new Error('broker away')
    events.docChanged.mockRejectedValueOnce(failure)
    const view = await useCases.import(SCOPE, { format: 'html', content: '<p>hello</p>' })
    expect(view.asset.id).toBe(DOC_ID)
    expect(unannounced).toHaveBeenCalledWith(DOC_ID, failure)
  })

  it('refuses a file that cannot be read', async () => {
    const { text } = harness()
    const useCases = new DocImportUseCases(
      { create: vi.fn() },
      {
        read: () => {
          throw new Error('broken')
        }
      },
      text,
      { docChanged: vi.fn() },
      () => NOW
    )
    await expect(useCases.import(SCOPE, { format: 'html', content: '<p>' })).rejects.toMatchObject({
      code: 'invalid',
      reason: 'doc_import_unreadable'
    })
    expect(text.seed).not.toHaveBeenCalled()
  })
})
