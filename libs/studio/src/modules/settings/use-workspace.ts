import { authClient } from '../../lib/auth/client'

export interface WorkspaceMember {
  readonly id: string
  readonly userId: string
  readonly role: string
  readonly user: { readonly name?: string | null; readonly email: string; readonly image?: string | null }
}

export interface WorkspaceInvitation {
  readonly id: string
  readonly email: string
  readonly role: string
  readonly status: string
}

export interface Workspace {
  readonly id: string
  readonly name: string
  readonly slug: string
  readonly members: readonly WorkspaceMember[]
  readonly invitations: readonly WorkspaceInvitation[]
}

export type WorkspaceRole = 'owner' | 'admin' | 'member'

/** A member can hold several roles, comma separated. The strongest one decides what they may do. */
export function strongestRole(role: string | null | undefined): WorkspaceRole {
  const roles = (role ?? '').split(',').map(part => part.trim())
  if (roles.includes('owner')) return 'owner'
  if (roles.includes('admin')) return 'admin'
  return 'member'
}

/** The open workspace with its people, and what the signed-in person may do in it. */
export function useWorkspace() {
  const { data: session } = authClient.useSession()
  const { data, isPending, refetch } = authClient.useActiveOrganization()
  const workspace = (data ?? null) as Workspace | null
  const userId = (session as { user?: { id: string } } | null | undefined)?.user?.id
  const me = workspace?.members.find(member => member.userId === userId) ?? null
  const role = me ? strongestRole(me.role) : null

  return {
    workspace,
    isPending,
    refetch,
    me,
    role,
    canManage: role === 'owner' || role === 'admin',
    isOwner: role === 'owner'
  }
}
