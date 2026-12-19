import type { AssetSnapshot, AssetVersionSnapshot } from './asset.entity'
import type { DocSnapshot } from './doc.entity'
import type { JobSnapshot } from './job.entity'
import type { ProjectSnapshot, TagSnapshot } from './project.entity'
import type { SavedViewSnapshot } from './saved-view.entity'
import type { UploadSession } from './upload-session'
import type {
  AssetCreatedPayload,
  DocCommentStatus,
  DocImportFormat,
  DocRole,
  DocSnapshotKind,
  JobType,
  NotificationKind,
  PushPlatform
} from '@libs/asset-contract'

export interface Page<TItem> {
  items: TItem[]
  nextCursor: string | null
}

export interface PageRequest {
  cursor?: string
  limit: number
}

/** All conditions narrow the result; tags are combined with AND. */
export interface AssetFilter {
  types?: Array<AssetSnapshot['type']>
  /** A project id, or null for assets that belong to no project. */
  projectId?: string | null
  tagIds?: string[]
  /** Inclusive. */
  createdFrom?: Date
  /** Exclusive. */
  createdTo?: Date
  /** Case-insensitive match on the title. */
  q?: string
  /** Ids the search index matched for `q`; an asset then qualifies by id or by title. */
  searchIds?: string[]
  /** true lists the trash; otherwise trashed assets are left out. */
  trashed?: boolean
}

/** Every method takes the organization first and never reads or writes outside it. */
export interface AssetRepository {
  createUploaded(asset: AssetSnapshot, original: AssetVersionSnapshot, job: JobSnapshot): Promise<void>
  find(organizationId: string, id: string): Promise<AssetSnapshot | null>
  listVersions(organizationId: string, assetId: string): Promise<AssetVersionSnapshot[]>
  findVersion(organizationId: string, assetId: string, versionId: string): Promise<AssetVersionSnapshot | null>
  list(organizationId: string, filter: AssetFilter, page: PageRequest): Promise<Page<AssetSnapshot>>
  /** Updates an asset that is not in the trash. */
  update(organizationId: string, asset: AssetSnapshot): Promise<boolean>
  /**
   * Batch changes return the ids they applied to. Ids outside the organization, unknown ids and ids in the
   * wrong state (trashed for edits, live for restore and purge) are skipped, not reported.
   */
  move(organizationId: string, ids: string[], projectId: string | null, now: Date): Promise<string[]>
  addTags(organizationId: string, userId: string, ids: string[], tagIds: string[], now: Date): Promise<string[]>
  removeTags(organizationId: string, ids: string[], tagIds: string[], now: Date): Promise<string[]>
  trash(organizationId: string, ids: string[], now: Date): Promise<string[]>
  restore(organizationId: string, ids: string[], now: Date): Promise<string[]>
  /** Deletes trashed assets and returns the versions whose files must go too. */
  purge(organizationId: string, ids: string[]): Promise<{ ids: string[]; versions: AssetVersionSnapshot[] }>
  /** True when the project and all tags exist in the organization. */
  ownsReferences(organizationId: string, projectId: string | null, tagIds: string[]): Promise<boolean>
  /** Counts and stored bytes per asset type. Bytes include every version and the trash; counts leave the trash out. */
  usage(organizationId: string): Promise<UsageRow[]>
}

export interface UsageRow {
  type: AssetSnapshot['type']
  count: number
  trashed: number
  bytes: number
}

export interface JobFilter {
  status?: JobSnapshot['status']
  assetId?: string
}

/** A job as lists show it: with the title of the asset it works on. */
export type JobView = JobSnapshot & { assetTitle: string | null }

export interface JobRepository {
  find(organizationId: string, id: string): Promise<JobView | null>
  list(organizationId: string, filter: JobFilter, page: PageRequest): Promise<Page<JobView>>
  /**
   * Puts a failed job back in the queue, as given. False when it is no longer failed. The worker
   * forgets it has seen the job's message, and an asset the job had marked failed is processing again.
   */
  requeue(job: JobSnapshot): Promise<boolean>
  /**
   * Stores a new queued job with what it needs to run. The caller chose the id: `exists` when the
   * same person already queued this very job (a repeated request), `taken` when the id belongs to
   * anything else.
   */
  createQueued(job: JobSnapshot, input: Readonly<Record<string, unknown>>): Promise<'created' | 'exists' | 'taken'>
}

export interface ProjectRepository {
  create(project: ProjectSnapshot): Promise<boolean>
  find(organizationId: string, id: string): Promise<ProjectSnapshot | null>
  list(organizationId: string): Promise<ProjectSnapshot[]>
  /** Changing or removing a project or tag also stamps its assets as changed at `now`: search reads names from them. */
  update(organizationId: string, project: ProjectSnapshot): Promise<'updated' | 'missing' | 'duplicate'>
  remove(organizationId: string, id: string, now: Date): Promise<boolean>
}

export interface TagRepository {
  create(tag: TagSnapshot): Promise<boolean>
  find(organizationId: string, id: string): Promise<TagSnapshot | null>
  list(organizationId: string): Promise<TagSnapshot[]>
  update(organizationId: string, tag: TagSnapshot, now: Date): Promise<'updated' | 'missing' | 'duplicate'>
  remove(organizationId: string, id: string, now: Date): Promise<boolean>
}

/** Full-text search over an organization's assets, backed by an index that may lag or be away. */
export interface AssetSearch {
  /** Matching asset ids, best first; null when the index cannot answer and the caller must do without. */
  matchingIds(organizationId: string, q: string): Promise<string[] | null>
}

/** Document text and saved versions, which live outside the relational database. */
export interface DocTextStore {
  /** Removes the text and versions of purged assets; ids that are not documents are ignored. */
  removeAll(assetIds: string[]): Promise<void>
  /** Saved versions of one document of the organization, newest first, without their text. */
  listVersions(organizationId: string, docId: string, limit: number): Promise<DocVersionRecord[]>
  /** Stores the text a new document starts with, before anyone has opened it. */
  seed(input: { docId: string; organizationId: string; state: Uint8Array; now: Date }): Promise<void>
}

/** Turns an uploaded Markdown, text or HTML file into the stored form of a document's text. */
export interface DocImportReader {
  read(format: DocImportFormat, content: string): Uint8Array
}

/** One saved version of a document, as the history lists it. */
export interface DocVersionRecord {
  id: string
  kind: DocSnapshotKind
  label: string | null
  authorId: string | null
  wordCount: number
  createdAt: Date
}

export interface SavedViewRepository {
  /** Appends the view after the ones the user holds; 'limit' when they already hold the most allowed. */
  create(view: SavedViewSnapshot, limit: number): Promise<SavedViewSnapshot | 'duplicate' | 'limit'>
  find(organizationId: string, userId: string, id: string): Promise<SavedViewSnapshot | null>
  list(organizationId: string, userId: string): Promise<SavedViewSnapshot[]>
  update(view: SavedViewSnapshot): Promise<'updated' | 'missing' | 'duplicate'>
  remove(organizationId: string, userId: string, id: string): Promise<boolean>
}

export interface UploadSessionStore {
  save(session: UploadSession): Promise<void>
  find(id: string): Promise<UploadSession | null>
}

export interface StoredPart {
  partNumber: number
  etag: string
  sizeBytes: number
}

/** S3-style multipart upload; the bucket is never publicly readable. */
export interface MultipartStorage {
  begin(key: string, mime: string): Promise<{ storageUploadId: string }>
  signPart(key: string, storageUploadId: string, partNumber: number, expiresInSeconds: number): Promise<string>
  listParts(key: string, storageUploadId: string): Promise<StoredPart[]>
  complete(key: string, storageUploadId: string, parts: Array<{ partNumber: number; etag: string }>): Promise<void>
  abort(key: string, storageUploadId: string): Promise<void>
  stat(key: string): Promise<{ sizeBytes: number } | null>
  remove(keys: string[]): Promise<void>
  /** A URL that reads the object without credentials. Signing is local: no request to storage. */
  signRead(key: string, options: SignReadOptions): Promise<string>
}

export interface SignReadOptions {
  /** The URL is signed as of this instant; pass a rounded time to get the same URL for a while. */
  signedAt: Date
  expiresInSeconds: number
  /** Sets Content-Disposition on the response; omitted, storage serves the object as stored. */
  download?: { filename: string; disposition: 'attachment' | 'inline' }
}

export interface ContentEventContext {
  userId: string
  organizationId: string
  correlationId: string
}

export interface ContentEventPublisher {
  assetCreated(context: ContentEventContext, payload: AssetCreatedPayload): Promise<void>
  /** Tells the job's queue group to run it. Carries the job's id, so repeats of it are recognised. */
  jobQueued(context: ContentEventContext, job: { id: string; type: JobType }): Promise<void>
  /** The stored text of a document changed outside an editing session; the worker re-reads it. */
  docChanged(context: ContentEventContext, docId: string): Promise<void>
}

export interface NotificationView {
  id: string
  kind: NotificationKind
  jobId: string
  jobType: JobType
  assetId: string | null
  title: string | null
  errorCode: string | null
  readAt: Date | null
  createdAt: Date
}

/** Notifications are private: every call names the organization and the person they belong to. */
export interface NotificationRepository {
  list(organizationId: string, userId: string, page: PageRequest): Promise<Page<NotificationView>>
  unread(organizationId: string, userId: string): Promise<number>
  /** Marks the named notifications read, or all unread ones without `ids`. Others' rows are skipped. */
  markRead(organizationId: string, userId: string, ids: readonly string[] | undefined, now: Date): Promise<void>
}

export interface PushDeviceRecord {
  userId: string
  token: string
  platform: PushPlatform
  locale: string | null
}

export interface PushDeviceRepository {
  /** A token names one installation: registering it again moves it to whoever is signed in there now. */
  save(device: PushDeviceRecord, now: Date): Promise<void>
  /** Removes the token if it is this person's. False when it was not. */
  remove(userId: string, token: string): Promise<boolean>
}

export const NOTIFICATION_REPOSITORY = Symbol('NotificationRepository')
export const PUSH_DEVICE_REPOSITORY = Symbol('PushDeviceRepository')
export const ASSET_REPOSITORY = Symbol('AssetRepository')
export const JOB_REPOSITORY = Symbol('JobRepository')
export const PROJECT_REPOSITORY = Symbol('ProjectRepository')
export const TAG_REPOSITORY = Symbol('TagRepository')
export const ASSET_SEARCH = Symbol('AssetSearch')
export const DOC_TEXT_STORE = Symbol('DocTextStore')
export const DOC_IMPORT_READER = Symbol('DocImportReader')
export const SAVED_VIEW_REPOSITORY = Symbol('SavedViewRepository')
export const UPLOAD_SESSION_STORE = Symbol('UploadSessionStore')
export const MULTIPART_STORAGE = Symbol('MultipartStorage')
export const CONTENT_EVENT_PUBLISHER = Symbol('ContentEventPublisher')

/** A document together with the asset it is. */
export interface DocRecord {
  asset: AssetSnapshot
  doc: DocSnapshot
}

export interface DocMemberProfile {
  userId: string
  name: string
  email: string
  image: string | null
}

export interface DocRepository {
  /** Stores the asset, the document and its first member (the owner) together. */
  create(asset: AssetSnapshot, doc: DocSnapshot): Promise<void>
  find(organizationId: string, id: string): Promise<DocRecord | null>
  /** Stores the workspace role and the member list as given. False when the document is gone. */
  saveAccess(doc: DocSnapshot): Promise<boolean>
  /** Name, email and avatar of those among the ids who are members of the organization. */
  profiles(organizationId: string, userIds: string[]): Promise<DocMemberProfile[]>
}

export interface CollabTokenIssuer {
  issue(
    claims: { docId: string; organizationId: string; userId: string; role: DocRole },
    now: Date
  ): { token: string; expiresAt: Date }
}

export interface DocCommentRecord {
  id: string
  authorId: string
  body: string
  createdAt: Date
}

export interface DocCommentThreadRecord {
  id: string
  docId: string
  organizationId: string
  authorId: string
  quote: string
  status: DocCommentStatus
  detachedAt: Date | null
  comments: DocCommentRecord[]
  createdAt: Date
  updatedAt: Date
}

/** Comment threads of documents. Every call names the organization and the document. */
export interface DocCommentRepository {
  /** Oldest first, each with its comments oldest first. */
  list(organizationId: string, docId: string, limit: number): Promise<DocCommentThreadRecord[]>
  find(organizationId: string, docId: string, threadId: string): Promise<DocCommentThreadRecord | null>
  /** Stores the thread with its first comment; `duplicate` when the id is taken, `limit` when the document is full. */
  create(thread: DocCommentThreadRecord, limit: number): Promise<'created' | 'duplicate' | 'limit'>
  /** Adds a comment to a thread; `limit` when the thread is full, `missing` when the thread is gone. */
  addComment(
    target: { organizationId: string; docId: string; threadId: string },
    comment: DocCommentRecord,
    limit: number
  ): Promise<'added' | 'limit' | 'missing'>
  setStatus(
    target: { organizationId: string; docId: string; threadId: string },
    change: { status: DocCommentStatus; userId: string; at: Date }
  ): Promise<boolean>
  remove(target: { organizationId: string; docId: string; threadId: string }): Promise<boolean>
}

export const DOC_REPOSITORY = Symbol('DocRepository')
export const DOC_COMMENT_REPOSITORY = Symbol('DocCommentRepository')
export const COLLAB_TOKEN_ISSUER = Symbol('CollabTokenIssuer')
