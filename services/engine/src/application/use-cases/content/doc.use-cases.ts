import type { ContentAccess, ContentScope } from './content-access'
import type { DocAssignableRole, DocRole, DocWorkspaceRole } from '@libs/asset-contract'
import type { AssetSnapshot } from '~/domain/content/asset.entity'
import type {
  AssetRepository,
  CollabTokenIssuer,
  DocMemberProfile,
  DocRecord,
  DocRepository,
  DocTextStore,
  DocVersionRecord
} from '~/domain/content/content.ports'
import type { DocSnapshot } from '~/domain/content/doc.entity'

import { collabColor, collabDocumentName, DOC_DEFAULT_TITLE, DOC_SNAPSHOT_LIST_LIMIT } from '@libs/asset-contract'

import { Asset } from '~/domain/content/asset.entity'
import { ContentError } from '~/domain/content/content.error'
import { Doc } from '~/domain/content/doc.entity'

export type DocMemberView = DocMemberProfile & { role: DocRole }

/** A document as the person asking sees it. */
export interface DocView {
  asset: AssetSnapshot
  doc: DocSnapshot
  role: DocRole
  members: DocMemberView[]
}

/** A saved version with the person who saved it, when they are still in the organization. */
export type DocVersionView = Omit<DocVersionRecord, 'authorId'> & {
  author: { id: string; name: string; image: string | null } | null
}

export interface CollabTokenView {
  token: string
  expiresAt: Date
  documentName: string
  role: DocRole
  user: { id: string; name: string; image: string | null; color: string }
}

/**
 * Rich-text documents. A document is an asset of the organization, so every member can find and open
 * it; what they may do inside is decided per document (see Doc). The text itself is not handled here:
 * clients edit it through the collaboration server with a token issued below.
 */
export class DocUseCases {
  constructor(
    private readonly docs: DocRepository,
    private readonly assets: Pick<AssetRepository, 'ownsReferences'>,
    private readonly access: ContentAccess,
    private readonly tokens: CollabTokenIssuer,
    private readonly text: Pick<DocTextStore, 'listVersions'>,
    private readonly newId: () => string,
    private readonly now: () => Date
  ) {}

  async create(
    scope: ContentScope,
    input: { title?: string; projectId?: string | null; tagIds?: string[] },
    /** Runs once the document's id is known and before the document exists, e.g. to store its first text. */
    prepare?: (id: string) => Promise<void>
  ): Promise<DocView> {
    await this.access.authorize(scope, 'write')
    const projectId = input.projectId ?? null
    const tagIds = input.tagIds ?? []
    if (!(await this.assets.ownsReferences(scope.organizationId, projectId, tagIds))) {
      throw new ContentError('invalid', 'unknown_project_or_tag')
    }
    const now = this.now()
    const id = this.newId()
    const asset = Asset.newDocument({
      id,
      ...scope,
      title: input.title ?? DOC_DEFAULT_TITLE,
      projectId,
      tagIds,
      now
    }).snapshot()
    const doc = Doc.create({ id, organizationId: scope.organizationId, ownerId: scope.userId, now }).snapshot()
    await prepare?.(id)
    await this.docs.create(asset, doc)
    return this.view(scope, { asset, doc })
  }

  async get(scope: ContentScope, id: string): Promise<DocView> {
    await this.access.authorize(scope, 'read')
    return this.view(scope, await this.load(scope, id))
  }

  /**
   * The saved versions of a document, newest first. Everyone who can open the document can see its
   * history; saving and restoring go through the collaboration connection, where the role is checked.
   */
  async listVersions(scope: ContentScope, id: string): Promise<DocVersionView[]> {
    await this.access.authorize(scope, 'read')
    await this.load(scope, id)
    const versions = await this.text.listVersions(scope.organizationId, id, DOC_SNAPSHOT_LIST_LIMIT)
    const authorIds = [...new Set(versions.flatMap(version => (version.authorId ? [version.authorId] : [])))]
    const profiles = await this.docs.profiles(scope.organizationId, authorIds)
    return versions.map(({ authorId, ...version }) => {
      const profile = profiles.find(candidate => candidate.userId === authorId)
      return { ...version, author: profile ? { id: profile.userId, name: profile.name, image: profile.image } : null }
    })
  }

  async shareWithWorkspace(scope: ContentScope, id: string, role: DocWorkspaceRole): Promise<DocView> {
    await this.access.authorize(scope, 'write')
    const record = await this.load(scope, id)
    const doc = Doc.restore(record.doc).shareWithWorkspace(scope.userId, role, this.now()).snapshot()
    return this.saveAccess(scope, record, doc)
  }

  async setMember(scope: ContentScope, id: string, userId: string, role: DocAssignableRole): Promise<DocView> {
    await this.access.authorize(scope, 'write')
    const record = await this.load(scope, id)
    const doc = Doc.restore(record.doc).setMember(scope.userId, userId, role, this.now()).snapshot()
    // Only people in the organization can be added; the id comes from the request and proves nothing.
    const [profile] = await this.docs.profiles(scope.organizationId, [userId])
    if (!profile) throw new ContentError('invalid', 'not_an_organization_member')
    return this.saveAccess(scope, record, doc)
  }

  async removeMember(scope: ContentScope, id: string, userId: string): Promise<DocView> {
    await this.access.authorize(scope, 'write')
    const record = await this.load(scope, id)
    const doc = Doc.restore(record.doc).removeMember(scope.userId, userId, this.now()).snapshot()
    return this.saveAccess(scope, record, doc)
  }

  /** A short-lived pass to the collaboration server, carrying the role the person holds right now. */
  async issueCollabToken(scope: ContentScope, id: string): Promise<CollabTokenView> {
    await this.access.authorize(scope, 'read')
    const record = await this.load(scope, id)
    if (record.asset.deletedAt) throw new ContentError('conflict', 'asset_in_trash')
    const role = Doc.restore(record.doc).roleOf(scope.userId)
    const [profile] = await this.docs.profiles(scope.organizationId, [scope.userId])
    if (!profile) throw new ContentError('forbidden')
    const { token, expiresAt } = this.tokens.issue({ docId: id, ...scope, role }, this.now())
    return {
      token,
      expiresAt,
      documentName: collabDocumentName(scope.organizationId, id),
      role,
      user: { id: profile.userId, name: profile.name, image: profile.image, color: collabColor(profile.userId) }
    }
  }

  private async load(scope: ContentScope, id: string): Promise<DocRecord> {
    const record = await this.docs.find(scope.organizationId, id)
    if (!record) throw new ContentError('not_found')
    return record
  }

  private async saveAccess(scope: ContentScope, record: DocRecord, doc: DocSnapshot): Promise<DocView> {
    if (!(await this.docs.saveAccess(doc))) throw new ContentError('not_found')
    return this.view(scope, { asset: record.asset, doc })
  }

  /** Members who have left the organization no longer show, and no longer have access. */
  private async view(scope: ContentScope, record: DocRecord): Promise<DocView> {
    const profiles = await this.docs.profiles(
      scope.organizationId,
      record.doc.members.map(member => member.userId)
    )
    const members = record.doc.members.flatMap(member => {
      const profile = profiles.find(candidate => candidate.userId === member.userId)
      return profile ? [{ ...profile, role: member.role }] : []
    })
    members.sort((left, right) => rank(right.role) - rank(left.role) || left.name.localeCompare(right.name))
    return { ...record, role: Doc.restore(record.doc).roleOf(scope.userId), members }
  }
}

function rank(role: DocRole): number {
  return role === 'owner' ? 3 : role === 'editor' ? 2 : 1
}
