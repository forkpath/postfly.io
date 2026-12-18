import type { DocAssignableRole, DocRole, DocWorkspaceRole } from '@libs/asset-contract'

import { DOC_MAX_MEMBERS, docRoleCanEdit, strongerDocRole } from '@libs/asset-contract'

import { ContentError } from './content.error'

export interface DocMemberSnapshot {
  userId: string
  role: DocRole
}

export interface DocSnapshot {
  /** The id of the asset this document is. */
  id: string
  organizationId: string
  workspaceRole: DocWorkspaceRole
  wordCount: number
  contentUpdatedAt: Date | null
  members: DocMemberSnapshot[]
  createdAt: Date
  updatedAt: Date
}

/**
 * Who may do what with one document. Everyone in the organization holds the workspace role; people
 * added by name hold their own role as well, and the stronger of the two counts. The person who
 * created the document owns it, and only the owner changes who has access.
 */
export class Doc {
  private constructor(private readonly state: DocSnapshot) {}

  static restore(state: DocSnapshot): Doc {
    return new Doc({ ...state, members: state.members.map(member => ({ ...member })) })
  }

  static create(input: { id: string; organizationId: string; ownerId: string; now: Date }): Doc {
    return new Doc({
      id: input.id,
      organizationId: input.organizationId,
      workspaceRole: 'editor',
      wordCount: 0,
      contentUpdatedAt: null,
      members: [{ userId: input.ownerId, role: 'owner' }],
      createdAt: input.now,
      updatedAt: input.now
    })
  }

  /** The role of a member of the organization. Callers check organization membership first. */
  roleOf(userId: string): DocRole {
    const own = this.state.members.find(member => member.userId === userId)?.role
    return own ? strongerDocRole(own, this.state.workspaceRole) : this.state.workspaceRole
  }

  canEdit(userId: string): boolean {
    return docRoleCanEdit(this.roleOf(userId))
  }

  shareWithWorkspace(actorId: string, role: DocWorkspaceRole, now: Date): Doc {
    this.requireOwner(actorId)
    return new Doc({ ...this.state, workspaceRole: role, updatedAt: now })
  }

  setMember(actorId: string, userId: string, role: DocAssignableRole, now: Date): Doc {
    this.requireOwner(actorId)
    const current = this.state.members.find(member => member.userId === userId)
    if (current?.role === 'owner') throw new ContentError('conflict', 'owner_role_fixed')
    if (!current && this.state.members.length >= DOC_MAX_MEMBERS) throw new ContentError('conflict', 'doc_member_limit')
    const others = this.state.members.filter(member => member.userId !== userId)
    return new Doc({ ...this.state, members: [...others, { userId, role }], updatedAt: now })
  }

  removeMember(actorId: string, userId: string, now: Date): Doc {
    this.requireOwner(actorId)
    const current = this.state.members.find(member => member.userId === userId)
    if (!current) throw new ContentError('not_found')
    if (current.role === 'owner') throw new ContentError('conflict', 'owner_role_fixed')
    return new Doc({
      ...this.state,
      members: this.state.members.filter(member => member.userId !== userId),
      updatedAt: now
    })
  }

  snapshot(): DocSnapshot {
    return { ...this.state, members: this.state.members.map(member => ({ ...member })) }
  }

  private requireOwner(actorId: string): void {
    const own = this.state.members.find(member => member.userId === actorId)?.role
    if (own !== 'owner') throw new ContentError('forbidden', 'owner_only')
  }
}
