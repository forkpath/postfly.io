import type { AssetSource } from '@libs/asset-contract'

/**
 * Server-side record of an upload in flight. The client only ever holds its id; ownership,
 * the storage key and the storage upload id never leave the server.
 */
export interface UploadSession {
  id: string
  organizationId: string
  userId: string
  assetId: string
  versionId: string
  storageKey: string
  storageUploadId: string
  filename: string
  mime: string
  sizeBytes: number
  partSize: number
  partCount: number
  title: string
  projectId: string | null
  tagIds: string[]
  source: AssetSource
  sourceUrl: string | null
  sourceTitle: string | null
  expiresAt: Date
  /** Set once the asset exists, so a repeated completion returns the same result. */
  completed: { assetId: string; jobId: string } | null
}
