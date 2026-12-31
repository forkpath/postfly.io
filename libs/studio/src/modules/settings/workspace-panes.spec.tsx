import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { WorkspaceGeneralPane } from './workspace-general-pane'
import { WorkspaceMembersPane } from './workspace-members-pane'

const state = vi.hoisted(() => ({
  me: 'm-owner',
  gone: vi.fn(),
  refetch: vi.fn(),
  update: vi.fn(),
  leave: vi.fn(),
  remove: vi.fn(),
  invite: vi.fn(),
  removeMember: vi.fn(),
  cancel: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() }
}))

const members = [
  { id: 'm-owner', userId: 'u-owner', role: 'owner', user: { name: 'Mira Chen', email: 'mira@example.com' } },
  { id: 'm-admin', userId: 'u-admin', role: 'admin', user: { name: 'Jon Park', email: 'jon@example.com' } },
  { id: 'm-member', userId: 'u-member', role: 'member', user: { name: '', email: 'ana@example.com' } }
]
const invitations = [
  { id: 'i-1', email: 'new@example.com', role: 'member', status: 'pending' },
  { id: 'i-2', email: 'old@example.com', role: 'member', status: 'canceled' }
]

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  })
}))
vi.mock('sonner', () => ({ toast: state.toast }))
vi.mock('../organization/lib/api', () => ({
  organization: {
    mutations: {
      update: { mutationFn: state.update },
      leave: { mutationFn: state.leave },
      delete: { mutationFn: state.remove },
      members: { invite: { mutationFn: state.invite }, remove: { mutationFn: state.removeMember } },
      invitations: { cancel: { mutationFn: state.cancel } }
    }
  }
}))
vi.mock('./use-workspace', async importOriginal => {
  const original = await importOriginal<typeof import('./use-workspace')>()
  return {
    ...original,
    useWorkspace: () => {
      const me = members.find(member => member.id === state.me) ?? null
      const role = me ? original.strongestRole(me.role) : null
      return {
        workspace: { id: 'org-1', name: 'Acme Studio', slug: 'acme', members, invitations },
        isPending: false,
        refetch: state.refetch,
        me,
        role,
        canManage: role === 'owner' || role === 'admin',
        isOwner: role === 'owner'
      }
    }
  }
})

function renderPane(pane: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  render(<QueryClientProvider client={client}>{pane}</QueryClientProvider>)
}

beforeEach(() => {
  state.me = 'm-owner'
  for (const mock of [state.refetch, state.update, state.leave, state.remove, state.invite, state.removeMember]) {
    mock.mockReset().mockResolvedValue({ data: {} })
  }
  state.cancel.mockReset().mockResolvedValue({ data: {} })
  state.gone.mockReset()
  state.toast.success.mockReset()
  state.toast.error.mockReset()
})
afterEach(cleanup)

describe('workspace general page', () => {
  it('renames the workspace only when the name really changed', async () => {
    renderPane(<WorkspaceGeneralPane onGone={state.gone} />)
    const input = screen.getByTestId('settings-workspace-name') as HTMLInputElement
    const save = screen.getByTestId('settings-workspace-save') as HTMLButtonElement
    expect(input.value).toBe('Acme Studio')
    expect(save.disabled).toBe(true)
    fireEvent.change(input, { target: { value: '  Acme Studio  ' } })
    expect(save.disabled).toBe(true)
    fireEvent.change(input, { target: { value: ' Harbor ' } })
    fireEvent.click(save)
    await waitFor(() => expect(state.update).toHaveBeenCalled())
    expect(state.update.mock.calls[0]?.[0]).toEqual({ organizationId: 'org-1', data: { name: 'Harbor' } })
    await waitFor(() => expect(state.toast.success).toHaveBeenCalledWith('product:settings.workspace.saved'))
    expect(state.refetch).toHaveBeenCalled()
  })

  it('reports a refused rename instead of calling it saved', async () => {
    state.update.mockResolvedValue({ error: { message: 'no' } })
    renderPane(<WorkspaceGeneralPane onGone={state.gone} />)
    fireEvent.change(screen.getByTestId('settings-workspace-name'), { target: { value: 'Harbor' } })
    fireEvent.click(screen.getByTestId('settings-workspace-save'))
    await waitFor(() => expect(state.toast.error).toHaveBeenCalledWith('product:settings.workspace.failed'))
    expect(state.toast.success).not.toHaveBeenCalled()
  })

  it('lets the owner delete, after confirming, and never offers the owner to leave', async () => {
    renderPane(<WorkspaceGeneralPane onGone={state.gone} />)
    expect(screen.queryByTestId('settings-workspace-leave')).toBeNull()
    fireEvent.click(screen.getByTestId('settings-workspace-delete'))
    expect(state.remove).not.toHaveBeenCalled()
    expect(screen.getByText('product:settings.workspace.deleteConfirm {"name":"Acme Studio"}')).toBeTruthy()
    fireEvent.click(screen.getByTestId('settings-confirm'))
    await waitFor(() => expect(state.remove).toHaveBeenCalled())
    expect(state.remove.mock.calls[0]?.[0]).toEqual({ organizationId: 'org-1' })
    await waitFor(() => expect(state.gone).toHaveBeenCalledTimes(1))
  })

  it('lets a member leave but not rename or delete', async () => {
    state.me = 'm-member'
    renderPane(<WorkspaceGeneralPane onGone={state.gone} />)
    expect((screen.getByTestId('settings-workspace-name') as HTMLInputElement).disabled).toBe(true)
    expect(screen.queryByTestId('settings-workspace-save')).toBeNull()
    expect(screen.queryByTestId('settings-workspace-delete')).toBeNull()
    fireEvent.click(screen.getByTestId('settings-workspace-leave'))
    fireEvent.click(screen.getByTestId('settings-confirm'))
    await waitFor(() => expect(state.leave).toHaveBeenCalled())
    expect(state.leave.mock.calls[0]?.[0]).toEqual({ organizationId: 'org-1' })
    await waitFor(() => expect(state.gone).toHaveBeenCalledTimes(1))
  })
})

describe('workspace members page', () => {
  it('lists everyone with their role and only pending invitations', () => {
    renderPane(<WorkspaceMembersPane />)
    const list = screen.getByTestId('settings-members')
    expect(list.querySelectorAll('li')).toHaveLength(3)
    expect(list.textContent).toContain('Mira Chen')
    expect(list.textContent).toContain('product:settings.members.you')
    expect(list.textContent).toContain('ana@example.com')
    const pending = screen.getByTestId('settings-invitations')
    expect(pending.textContent).toContain('new@example.com')
    expect(pending.textContent).not.toContain('old@example.com')
  })

  it('sends an invitation only for a real address, lower-cased, and clears the field', async () => {
    renderPane(<WorkspaceMembersPane />)
    const email = screen.getByTestId('settings-invite-email') as HTMLInputElement
    const send = screen.getByTestId('settings-invite-send') as HTMLButtonElement
    fireEvent.change(email, { target: { value: 'not-an-address' } })
    expect(send.disabled).toBe(true)
    fireEvent.change(email, { target: { value: ' Sam@Example.com ' } })
    fireEvent.click(send)
    await waitFor(() => expect(state.invite).toHaveBeenCalled())
    expect(state.invite.mock.calls[0]?.[0]).toEqual({
      organizationId: 'org-1',
      email: 'sam@example.com',
      role: 'member'
    })
    await waitFor(() => expect(email.value).toBe(''))
    expect(state.toast.success).toHaveBeenCalledWith('product:settings.members.sent')
  })

  it('keeps the address when the invitation is refused', async () => {
    state.invite.mockResolvedValue({ error: { message: 'already a member' } })
    renderPane(<WorkspaceMembersPane />)
    const email = screen.getByTestId('settings-invite-email') as HTMLInputElement
    fireEvent.change(email, { target: { value: 'sam@example.com' } })
    fireEvent.click(screen.getByTestId('settings-invite-send'))
    await waitFor(() => expect(state.toast.error).toHaveBeenCalledWith('product:settings.members.failed'))
    expect(email.value).toBe('sam@example.com')
  })

  it('lets the owner remove others after confirming, never themselves', async () => {
    renderPane(<WorkspaceMembersPane />)
    expect(screen.queryByTestId('settings-member-remove-m-owner')).toBeNull()
    fireEvent.click(screen.getByTestId('settings-member-remove-m-admin'))
    expect(state.removeMember).not.toHaveBeenCalled()
    fireEvent.click(screen.getByTestId('settings-confirm'))
    await waitFor(() => expect(state.removeMember).toHaveBeenCalled())
    expect(state.removeMember.mock.calls[0]?.[0]).toEqual({ organizationId: 'org-1', memberIdOrEmail: 'm-admin' })
  })

  it('lets an admin remove members but not the owner', () => {
    state.me = 'm-admin'
    renderPane(<WorkspaceMembersPane />)
    expect(screen.queryByTestId('settings-member-remove-m-owner')).toBeNull()
    expect(screen.queryByTestId('settings-member-remove-m-admin')).toBeNull()
    expect(screen.getByTestId('settings-member-remove-m-member')).toBeTruthy()
  })

  it('shows a plain member the list without any way to invite, remove or cancel', () => {
    state.me = 'm-member'
    renderPane(<WorkspaceMembersPane />)
    expect(screen.queryByTestId('settings-invite-email')).toBeNull()
    expect(document.querySelector('[data-testid^="settings-member-remove-"]')).toBeNull()
    expect(screen.queryByTestId('settings-invitation-cancel-i-1')).toBeNull()
  })

  it('cancels a pending invitation', async () => {
    renderPane(<WorkspaceMembersPane />)
    fireEvent.click(screen.getByTestId('settings-invitation-cancel-i-1'))
    await waitFor(() => expect(state.cancel).toHaveBeenCalled())
    expect(state.cancel.mock.calls[0]?.[0]).toEqual({ invitationId: 'i-1' })
    await waitFor(() => expect(state.toast.success).toHaveBeenCalledWith('product:settings.members.cancelled'))
  })
})
