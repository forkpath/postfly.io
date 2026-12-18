import type { CollabSession, VersionChange, VersionOutcome } from './collab-session'
import type { DocSnapshot } from '@libs/asset-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { VersionHistory } from './version-history'

const DOC_ID = '00000000-0000-4000-8000-000000000001'

function version(overrides: Partial<DocSnapshot>): DocSnapshot {
  return {
    id: '00000000-0000-4000-8000-0000000000a1',
    kind: 'manual',
    label: 'First draft',
    author: { id: 'user-1', name: 'Mina', image: null },
    wordCount: 12,
    createdAt: '2026-12-18T10:00:00.000Z',
    ...overrides
  }
}
const VERSIONS = [
  version({ id: '00000000-0000-4000-8000-0000000000a3', kind: 'rollback', label: null, wordCount: 30 }),
  version({ id: '00000000-0000-4000-8000-0000000000a2', kind: 'auto', label: null, author: null, wordCount: 20 }),
  version({})
]

const server = vi.hoisted(() => ({ get: vi.fn() }))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  })
}))
vi.mock('../product-shell', () => ({ useWorkspaceId: () => 'org-1' }))
vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => server
}))

function fakeSession() {
  const listeners = new Set<(change: VersionChange) => void>()
  const waiting: ((outcome: VersionOutcome) => void)[] = []
  const requestVersion = vi.fn(
    (_: Parameters<CollabSession['requestVersion']>[0]) =>
      new Promise<VersionOutcome>(resolve => {
        waiting.push(resolve)
      })
  )
  const session = {
    requestVersion,
    onVersionChange: (listener: (change: VersionChange) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }
  } as unknown as CollabSession
  return {
    session,
    requestVersion,
    listeners,
    answer: (outcome: VersionOutcome) => act(async () => waiting.shift()?.(outcome)),
    announce: (change: VersionChange['change']) =>
      act(() => {
        for (const listener of listeners) listener({ type: 'version.changed', change, snapshotId: 's', userId: 'u' })
      })
  }
}

function renderHistory(props: Partial<Parameters<typeof VersionHistory>[0]> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const fake = fakeSession()
  const onOpenChange = vi.fn()
  const view = render(
    <QueryClientProvider client={client}>
      <VersionHistory
        docId={DOC_ID}
        session={fake.session}
        canEdit
        online
        open
        onOpenChange={onOpenChange}
        {...props}
      />
    </QueryClientProvider>
  )
  return { ...fake, ...view, onOpenChange }
}
const rows = () => screen.getAllByTestId('doc-version')
const saveButton = () => screen.getByTestId('doc-history-save') as HTMLButtonElement
const nameField = () => screen.getByTestId('doc-history-name') as HTMLInputElement

beforeEach(() => {
  server.get.mockReset().mockResolvedValue({ items: VERSIONS })
})
afterEach(cleanup)

describe('@m1.2 P-2.4 M1.2-A5 version history', () => {
  it('lists the versions newest first with how each came about, who saved it and its length', async () => {
    renderHistory()
    await waitFor(() => expect(rows()).toHaveLength(3))
    expect(server.get).toHaveBeenCalledWith(`/organizations/org-1/docs/${DOC_ID}/versions`)
    expect(rows().map(row => row.dataset['kind'])).toEqual(['rollback', 'auto', 'manual'])
    expect(rows()[0]?.textContent).toContain('product:doc.history.kind.rollback')
    expect(rows()[0]?.textContent).toContain('Mina')
    expect(rows()[1]?.textContent).toContain('product:doc.history.kind.auto')
    expect(rows()[1]?.textContent).not.toContain('Mina')
    expect(rows()[2]?.textContent).toContain('First draft')
    expect(rows()[2]?.textContent).toContain('product:doc.words {"count":12}')
  })

  it('does not ask for the versions until the panel is opened', () => {
    renderHistory({ open: false })
    expect(server.get).not.toHaveBeenCalled()
    expect(screen.queryByTestId('doc-history')).toBeNull()
  })

  it('says so when there are none yet or the list cannot be read', async () => {
    server.get.mockResolvedValue({ items: [] })
    renderHistory()
    expect(await screen.findByText('product:doc.history.empty')).toBeTruthy()
    cleanup()
    server.get.mockRejectedValue(new Error('down'))
    renderHistory()
    expect(await screen.findByText('product:doc.history.loadFailed')).toBeTruthy()
  })

  it('saves a named version over the connection and reads the list again', async () => {
    const { requestVersion, answer } = renderHistory()
    await waitFor(() => expect(rows()).toHaveLength(3))
    fireEvent.change(nameField(), { target: { value: '  Before the rewrite  ' } })
    fireEvent.click(saveButton())
    expect(requestVersion).toHaveBeenCalledWith({ type: 'version.save', label: 'Before the rewrite' })
    expect(saveButton().disabled).toBe(true)
    expect(saveButton().textContent).toBe('product:doc.history.saving')

    await answer({ ok: true, snapshotId: 's' })
    expect(nameField().value).toBe('')
    expect(saveButton().disabled).toBe(false)
    await waitFor(() => expect(server.get).toHaveBeenCalledTimes(2))

    // 不起名字也能保存。
    fireEvent.submit(nameField())
    expect(requestVersion).toHaveBeenLastCalledWith({ type: 'version.save' })
  })

  it('keeps the name and explains when saving fails', async () => {
    const { answer } = renderHistory()
    await waitFor(() => expect(rows()).toHaveLength(3))
    fireEvent.change(nameField(), { target: { value: 'Draft' } })
    fireEvent.click(saveButton())
    await answer({ ok: false, error: 'timeout' })
    expect(screen.getByTestId('doc-history-error').textContent).toBe('product:doc.history.error.timeout')
    expect(nameField().value).toBe('Draft')
    expect(server.get).toHaveBeenCalledTimes(1)
  })

  it('restores a version only after it is confirmed', async () => {
    const { requestVersion, answer } = renderHistory()
    await waitFor(() => expect(rows()).toHaveLength(3))
    const row = () => rows()[2] as HTMLElement
    fireEvent.click(within(row()).getByTestId('doc-version-restore'))
    expect(requestVersion).not.toHaveBeenCalled()
    expect(within(row()).getByText('product:doc.history.confirmHint')).toBeTruthy()

    fireEvent.click(within(row()).getByRole('button', { name: 'product:doc.history.cancel' }))
    expect(within(row()).queryByTestId('doc-version-confirm')).toBeNull()

    fireEvent.click(within(row()).getByTestId('doc-version-restore'))
    fireEvent.click(within(row()).getByTestId('doc-version-confirm'))
    expect(requestVersion).toHaveBeenCalledWith({ type: 'version.restore', snapshotId: VERSIONS[2]?.id })
    expect(within(row()).getByTestId('doc-version-confirm').textContent).toBe('product:doc.history.restoring')

    await answer({ ok: true, snapshotId: 's' })
    await waitFor(() => expect(within(row()).queryByTestId('doc-version-confirm')).toBeNull())
    await waitFor(() => expect(server.get).toHaveBeenCalledTimes(2))
  })

  it('explains a restore the server refused', async () => {
    const { answer } = renderHistory()
    await waitFor(() => expect(rows()).toHaveLength(3))
    fireEvent.click(within(rows()[0] as HTMLElement).getByTestId('doc-version-restore'))
    fireEvent.click(screen.getByTestId('doc-version-confirm'))
    await answer({ ok: false, error: 'not_found' })
    expect(screen.getByTestId('doc-history-error').textContent).toBe('product:doc.history.error.not_found')
  })

  it('reads the list again when someone else saves or restores, and stops listening when closed', async () => {
    const { announce, listeners, unmount } = renderHistory()
    await waitFor(() => expect(rows()).toHaveLength(3))
    announce('saved')
    await waitFor(() => expect(server.get).toHaveBeenCalledTimes(2))
    unmount()
    expect(listeners.size).toBe(0)
  })

  it('M1.2-A11 shows a viewer the versions without the means to save or restore', async () => {
    renderHistory({ canEdit: false })
    await waitFor(() => expect(rows()).toHaveLength(3))
    expect(screen.queryByTestId('doc-history-save')).toBeNull()
    expect(screen.queryByTestId('doc-version-restore')).toBeNull()
    expect(screen.getByText('product:doc.history.viewOnly')).toBeTruthy()
  })

  it('waits for the connection before saving or restoring', async () => {
    const { requestVersion } = renderHistory({ online: false })
    await waitFor(() => expect(rows()).toHaveLength(3))
    expect(saveButton().disabled).toBe(true)
    expect((within(rows()[0] as HTMLElement).getByTestId('doc-version-restore') as HTMLButtonElement).disabled).toBe(
      true
    )
    expect(screen.getByText('product:doc.history.offline')).toBeTruthy()
    fireEvent.submit(nameField())
    expect(requestVersion).not.toHaveBeenCalled()
  })

  it('has nothing to send through before the session exists', async () => {
    renderHistory({ session: null })
    await waitFor(() => expect(rows()).toHaveLength(3))
    expect(saveButton().disabled).toBe(true)
  })
})
