import { randomUUID } from 'node:crypto'
import type { JobRow } from './job.store'
import type { PrismaService } from '@libs/pg-dao'

import { assetStorageKey } from '@libs/asset-contract'

export interface RenditionFile {
  /** What the file is for: `thumbnail`, `preview`. Clients pick renditions by this. */
  role: string
  filename: string
  mime: string
  sizeBytes: number
  /** Stores the file under the given key. */
  write(storageKey: string): Promise<void>
}

/**
 * Stores a file a job made from an asset and records it as a rendition. A job owns at most one
 * rendition: when it runs again it overwrites the file and the row it wrote before.
 */
export async function saveRendition(
  prisma: PrismaService,
  job: Pick<JobRow, 'id' | 'organizationId'>,
  asset: { id: string; userId: string },
  file: RenditionFile
): Promise<void> {
  const existing = await prisma.assetVersion.findFirst({
    where: { assetId: asset.id, organizationId: job.organizationId, kind: 'rendition', createdByJobId: job.id },
    select: { id: true, storageKey: true }
  })
  const versionId = existing?.id ?? randomUUID()
  const storageKey =
    existing?.storageKey ??
    assetStorageKey({ organizationId: job.organizationId, assetId: asset.id, versionId, filename: file.filename })
  await file.write(storageKey)
  const data = { mime: file.mime, sizeBytes: BigInt(file.sizeBytes), params: { role: file.role } }
  if (existing) {
    await prisma.assetVersion.update({ where: { id: existing.id }, data })
    return
  }
  await prisma.assetVersion.create({
    data: {
      ...data,
      id: versionId,
      assetId: asset.id,
      organizationId: job.organizationId,
      userId: asset.userId,
      kind: 'rendition',
      storageKey,
      createdByJobId: job.id
    }
  })
}
