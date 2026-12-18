import { z } from 'zod'

import { ASSET_TITLE_MAX_LENGTH } from './asset'
import { actorIdSchema, entityParamsSchema, idSchema, isoDateSchema } from './shared'

/** Mime type of a rich-text document. Its text is not a file: it lives in the collaboration store. */
export const DOC_MIME = 'application/vnd.postfly.doc'

/** What someone may do with one document, strongest first. */
export const DOC_ROLES = ['owner', 'editor', 'viewer'] as const
export const docRoleSchema = z.enum(DOC_ROLES)
export type DocRole = z.infer<typeof docRoleSchema>

/** What every member of the organization may do with a document without being added to it by name. */
export const DOC_WORKSPACE_ROLES = ['editor', 'viewer'] as const
export const docWorkspaceRoleSchema = z.enum(DOC_WORKSPACE_ROLES)
export type DocWorkspaceRole = z.infer<typeof docWorkspaceRoleSchema>

/** Roles an owner can hand out; ownership itself stays with whoever created the document. */
export const DOC_ASSIGNABLE_ROLES = ['editor', 'viewer'] as const
export const docAssignableRoleSchema = z.enum(DOC_ASSIGNABLE_ROLES)
export type DocAssignableRole = z.infer<typeof docAssignableRoleSchema>

const RANK: Record<DocRole, number> = { owner: 3, editor: 2, viewer: 1 }

/** The stronger of two roles. */
export function strongerDocRole(left: DocRole, right: DocRole): DocRole {
  return RANK[left] >= RANK[right] ? left : right
}

export function docRoleCanEdit(role: DocRole): boolean {
  return role !== 'viewer'
}

export const DOC_DEFAULT_TITLE = 'Untitled'
export const DOC_MAX_MEMBERS = 50

export const docMemberSchema = z.object({
  userId: actorIdSchema,
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  role: docRoleSchema
})
export type DocMember = z.infer<typeof docMemberSchema>

export const docSchema = z.object({
  /** The id of the document's asset; the same id addresses it in the library. */
  id: idSchema,
  title: z.string(),
  projectId: idSchema.nullable(),
  workspaceRole: docWorkspaceRoleSchema,
  /** What the person asking may do, from their own membership and the workspace role together. */
  role: docRoleSchema,
  wordCount: z.number().int().nonnegative(),
  contentUpdatedAt: isoDateSchema.nullable(),
  /** Set while the document sits in the trash; it cannot be opened for editing then. */
  deletedAt: isoDateSchema.nullable(),
  members: z.array(docMemberSchema),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema
})
export type Doc = z.infer<typeof docSchema>

export const createDocReqSchema = z.strictObject({
  title: z.string().trim().min(1).max(ASSET_TITLE_MAX_LENGTH).optional(),
  projectId: idSchema.nullable().optional(),
  tagIds: z.array(idSchema).max(20).optional()
})
export type CreateDocReq = z.infer<typeof createDocReqSchema>

export const updateDocReqSchema = z.strictObject({ workspaceRole: docWorkspaceRoleSchema })
export type UpdateDocReq = z.infer<typeof updateDocReqSchema>

export const docMemberParamsSchema = entityParamsSchema.extend({ userId: actorIdSchema })
export type DocMemberParams = z.infer<typeof docMemberParamsSchema>

export const setDocMemberReqSchema = z.strictObject({ role: docAssignableRoleSchema })
export type SetDocMemberReq = z.infer<typeof setDocMemberReqSchema>

/** How long a collaboration token is good for. Clients ask for a new one before it runs out. */
export const COLLAB_TOKEN_TTL_SECONDS = 5 * 60

/** The name a client gives the collaboration server for a document. */
export function collabDocumentName(organizationId: string, docId: string): string {
  return `doc:${organizationId}:${docId}`
}

export function parseCollabDocumentName(name: string): { organizationId: string; docId: string } | null {
  const match = /^doc:([^:]{1,128}):([^:]{1,128})$/.exec(name)
  return match ? { organizationId: match[1] as string, docId: match[2] as string } : null
}

export const collabTokenSchema = z.object({
  token: z.string().min(1),
  expiresAt: isoDateSchema,
  documentName: z.string().min(1),
  role: docRoleSchema,
  /** How the person shows up to others in the document: name, avatar and cursor colour. */
  user: z.object({
    id: actorIdSchema,
    name: z.string(),
    image: z.string().nullable(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/)
  })
})
export type CollabToken = z.infer<typeof collabTokenSchema>

/** Cursor colours, picked per person so the same collaborator keeps the same colour everywhere. */
export const COLLAB_COLORS = [
  '#5B7F3A',
  '#B5532E',
  '#2E6F8E',
  '#8A4FA3',
  '#B8892B',
  '#2F8F7A',
  '#B03A5B',
  '#4F5FB5'
] as const

export function collabColor(userId: string): string {
  let hash = 0
  for (let index = 0; index < userId.length; index += 1) hash = (hash * 31 + userId.charCodeAt(index)) >>> 0
  return COLLAB_COLORS[hash % COLLAB_COLORS.length] as string
}
