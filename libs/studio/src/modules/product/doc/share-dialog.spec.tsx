import type { ReactNode } from 'react'
import type { Doc } from '@libs/asset-contract'

import { createContext, useContext } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { docKeys } from '@libs/api-client'

import { ShareDialog, workspaceMembersOf } from './share-dialog'

const ORG = 'org-1'
const DOC_ID = '00000000-0000-4000-8000-000000000001'
const now = '2026-12-18T10:00:00.000Z'

function doc(overrides: Partial<Doc> = {}): Doc {
  return {
    id: DOC_ID,
    title: 'Kyoto',
    projectId: null,
    workspaceRole: 'editor',
    role: 'owner',
    wordCount: 0,
    contentUpdatedAt: null,
    deletedAt: null,
    members: [
      { userId: 'u-owner', name: 'Mina', email: 'mina@example.test', image: null, role: 'owner' },
      { userId: 'u-leo', name: 'Leo', email: 'leo@example.test', image: null, role: 'viewer' }
    ],
    createdAt: now,
    updatedAt: now,
    ...overrides
  }
}

const server = vi.hoisted(() => ({ patch: vi.fn(), put: vi.fn(), delete: vi.fn() }))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  })
}))
vi.mock('../product-shell', () => ({ useWorkspaceId: () => 'org-1' }))
vi.mock('../../../lib/auth/client', () => ({ authClient: { organization: { listMembers: vi.fn() } } }))
vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => server
}))
// The real select needs pointer APIs the test DOM lacks; a plain list of options keeps its contract.
vi.mock('@libs/ui-web', async importOriginal => {
  const Context = createContext<{ disabled?: boolean; onValueChange?: (value: string) => void }>({})
  return {
    ...(await importOriginal<typeof import('@libs/ui-web')>()),
    Select: (props: { disabled?: boolean; onValueChange?: (value: string) => void; children: ReactNode }) => (
      <Context.Provider value={props}>{props.children}</Context.Provider>
    ),
    SelectTrigger: (props: { 'aria-label'?: string; children: ReactNode }) => {
      const { disabled } = useContext(Context)
      return (
        <div role="group" aria-label={props['aria-label']} aria-disabled={disabled}>
          {props.children}
        </div>
      )
    },
    SelectValue: () => null,
    SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
    SelectItem: ({ value, children }: { value: string; children: ReactNode }) => {
      const { disabled, onValueChange } = useContext(Context)
      return (
        <button
          type="button"
          role="option"
          aria-selected="false"
          disabled={disabled}
          onClick={() => onValueChange?.(value)}
        >
          {children}
        </button>
      )
    }
  }
})

const listMembers = vi.fn()

function renderDialog(current: Doc) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <ShareDialog doc={current} open onOpenChange={() => undefined} listMembers={listMembers} />
    </QueryClientProvider>
  )
  return { client, ...view }
}

beforeEach(() => {
  server.patch.mockReset().mockImplementation(async () => doc({ workspaceRole: 'viewer' }))
  server.put.mockReset().mockImplementation(async () => doc())
  server.delete.mockReset().mockImplementation(async () => doc({ members: [doc().members[0] as Doc['members'][0]] }))
  listMembers.mockReset().mockResolvedValue([
    { userId: 'u-owner', name: 'Mina', email: 'mina@example.test', image: null },
    { userId: 'u-leo', name: 'Leo', email: 'leo@example.test', image: null },
    { userId: 'u-ana', name: '', email: 'ana@example.test', image: null }
  ])
})
afterEach(cleanup)

describe('@m1.2 P-2.4 M1.2-A11 sharing a document', () => {
  it('lets the owner set what the whole workspace may do and keeps the fresh answer', async () => {
    const { client } = renderDialog(doc())
    const dialog = screen.getByTestId('doc-share-dialog')
    expect(dialog.textContent).toContain('product:doc.share.description')

    fireEvent.click(screen.getAllByRole('option', { name: 'product:doc.share.role.viewer' })[0] as HTMLElement)
    await waitFor(() =>
      expect(server.patch).toHaveBeenCalledWith(`/organizations/${ORG}/docs/${DOC_ID}`, { workspaceRole: 'viewer' })
    )
    await waitFor(() => expect(client.getQueryData<Doc>(docKeys.doc(ORG, DOC_ID))?.workspaceRole).toBe('viewer'))
  })

  it('lets the owner change, remove and add named people, but never the owner entry', async () => {
    renderDialog(doc())
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(rows[0] as HTMLElement).queryByRole('option')).toBeNull()
    expect(rows[0]?.textContent).toContain('product:doc.share.role.owner')

    const leo = within(rows[1] as HTMLElement)
    fireEvent.click(leo.getByRole('option', { name: 'product:doc.share.role.editor' }))
    await waitFor(() =>
      expect(server.put).toHaveBeenCalledWith(`/organizations/${ORG}/docs/${DOC_ID}/members/u-leo`, { role: 'editor' })
    )
    fireEvent.click(leo.getByRole('button', { name: 'product:doc.share.remove {"name":"Leo"}' }))
    await waitFor(() =>
      expect(server.delete).toHaveBeenCalledWith(`/organizations/${ORG}/docs/${DOC_ID}/members/u-leo`)
    )

    // Only workspace members without their own access are offered.
    const candidate = await screen.findByRole('option', { name: 'ana@example.test' })
    expect(screen.queryByRole('option', { name: 'Leo' })).toBeNull()
    fireEvent.click(candidate)
    await waitFor(() =>
      expect(server.put).toHaveBeenCalledWith(`/organizations/${ORG}/docs/${DOC_ID}/members/u-ana`, { role: 'editor' })
    )
    expect(listMembers).toHaveBeenCalledWith(ORG)
  })

  it('shows everyone else the list without anything to change', () => {
    renderDialog(doc({ role: 'editor' }))
    expect(screen.getByTestId('doc-share-dialog').textContent).toContain('product:doc.share.ownerOnly')
    expect(screen.getByRole('group', { name: 'product:doc.share.workspace' }).getAttribute('aria-disabled')).toBe(
      'true'
    )
    expect(screen.queryByRole('button', { name: /product:doc.share.remove/ })).toBeNull()
    expect(screen.getAllByRole('listitem')[1]?.textContent).toContain('product:doc.share.role.viewer')
    expect(listMembers).not.toHaveBeenCalled()
  })

  it('says so when nobody has their own access, when everyone is listed, and when a change fails', async () => {
    listMembers.mockResolvedValue([])
    server.patch.mockRejectedValue(new Error('offline'))
    renderDialog(doc({ members: [] }))
    expect(screen.getByText('product:doc.share.none')).toBeTruthy()
    expect(await screen.findByText('product:doc.share.noCandidates')).toBeTruthy()

    fireEvent.click(screen.getByRole('option', { name: 'product:doc.share.role.viewer' }))
    expect((await screen.findByRole('alert')).textContent).toBe('product:doc.share.failed')
  })

  it('reads workspace members from either envelope and ignores rows without a person', () => {
    const row = {
      userId: 'u1',
      user: { name: 'Mina', email: 'mina@example.test', image: 'https://cdn.example.test/m.png' }
    }
    const expected = [
      { userId: 'u1', name: 'Mina', email: 'mina@example.test', image: 'https://cdn.example.test/m.png' }
    ]
    expect(workspaceMembersOf({ data: { members: [row] } })).toEqual(expected)
    expect(workspaceMembersOf({ members: [row, { user: {} }] })).toEqual(expected)
    expect(workspaceMembersOf([{ userId: 'u2' }])).toEqual([{ userId: 'u2', name: '', email: '', image: null }])
    expect(workspaceMembersOf(null)).toEqual([])
    expect(workspaceMembersOf({ data: null })).toEqual([])
  })
})
