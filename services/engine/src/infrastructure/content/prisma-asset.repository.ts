import type { JobError, JobType } from '@libs/asset-contract'
import type { AssetSnapshot, AssetVersionSnapshot } from '~/domain/content/asset.entity'
import type {
  AssetFilter,
  AssetRepository,
  JobFilter,
  JobRepository,
  Page,
  PageRequest
} from '~/domain/content/content.ports'
import type { JobSnapshot } from '~/domain/content/job.entity'

import { Injectable } from '@nestjs/common'

import { jobErrorSchema, jobTypeSchema } from '@libs/asset-contract'
import { Prisma, prisma } from '@libs/pg-dao'

import { afterCursor, decodeCursor, toPage } from './cursor'

type AssetRow = Prisma.AssetGetPayload<{ include: { tags: { select: { tagId: true } } } }>
type VersionRow = Prisma.AssetVersionGetPayload<object>
type JobRow = Prisma.JobGetPayload<object>

const withTags = { tags: { select: { tagId: true }, orderBy: { createdAt: 'asc' } } } as const

function toAsset(row: AssetRow): AssetSnapshot {
  return {
    id: row.id,
    organizationId: row.organizationId,
    userId: row.userId,
    type: row.type,
    title: row.title,
    projectId: row.projectId,
    source: row.source,
    sourceUrl: row.sourceUrl,
    status: row.status,
    mime: row.mime,
    sizeBytes: Number(row.sizeBytes),
    durationMs: row.durationMs,
    width: row.width,
    height: row.height,
    tagIds: row.tags.map(tag => tag.tagId),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  }
}

function toVersion(row: VersionRow): AssetVersionSnapshot {
  return {
    id: row.id,
    assetId: row.assetId,
    organizationId: row.organizationId,
    userId: row.userId,
    kind: row.kind,
    storageKey: row.storageKey,
    mime: row.mime,
    sizeBytes: Number(row.sizeBytes),
    params: row.params && typeof row.params === 'object' && !Array.isArray(row.params) ? { ...row.params } : null,
    createdByJobId: row.createdByJobId,
    createdAt: row.createdAt
  }
}

export function toJob(row: JobRow): JobSnapshot {
  // A row this code did not write (unknown type, malformed error) must fail loudly, not be coerced.
  const type: JobType = jobTypeSchema.parse(row.type)
  const error: JobError | null = row.error === null ? null : jobErrorSchema.parse(row.error)
  return {
    id: row.id,
    organizationId: row.organizationId,
    userId: row.userId,
    type,
    status: row.status,
    progress: row.progress,
    assetId: row.assetId,
    parentRunId: row.parentRunId,
    attempts: row.attempts,
    error,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt
  }
}

@Injectable()
export class PrismaAssetRepository implements AssetRepository {
  async createUploaded(asset: AssetSnapshot, original: AssetVersionSnapshot, job: JobSnapshot): Promise<void> {
    await prisma.$transaction([
      prisma.asset.create({
        data: {
          id: asset.id,
          organizationId: asset.organizationId,
          userId: asset.userId,
          type: asset.type,
          title: asset.title,
          projectId: asset.projectId,
          source: asset.source,
          sourceUrl: asset.sourceUrl,
          status: asset.status,
          mime: asset.mime,
          sizeBytes: BigInt(asset.sizeBytes),
          createdAt: asset.createdAt,
          updatedAt: asset.updatedAt,
          tags: {
            create: asset.tagIds.map(tagId => ({
              tagId,
              organizationId: asset.organizationId,
              userId: asset.userId
            }))
          }
        }
      }),
      prisma.assetVersion.create({
        data: {
          id: original.id,
          assetId: original.assetId,
          organizationId: original.organizationId,
          userId: original.userId,
          kind: original.kind,
          storageKey: original.storageKey,
          mime: original.mime,
          sizeBytes: BigInt(original.sizeBytes),
          createdAt: original.createdAt
        }
      }),
      prisma.job.create({
        data: {
          id: job.id,
          organizationId: job.organizationId,
          userId: job.userId,
          type: job.type,
          status: job.status,
          progress: job.progress,
          assetId: job.assetId,
          attempts: job.attempts,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt
        }
      })
    ])
  }

  async find(organizationId: string, id: string): Promise<AssetSnapshot | null> {
    const row = await prisma.asset.findFirst({ where: { id, organizationId }, include: withTags })
    return row ? toAsset(row) : null
  }

  async listVersions(organizationId: string, assetId: string): Promise<AssetVersionSnapshot[]> {
    const rows = await prisma.assetVersion.findMany({
      where: { assetId, organizationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
    })
    return rows.map(toVersion)
  }

  async list(organizationId: string, filter: AssetFilter, page: PageRequest): Promise<Page<AssetSnapshot>> {
    const rows = await prisma.asset.findMany({
      where: {
        organizationId,
        ...(filter.type ? { type: filter.type } : {}),
        ...(filter.projectId ? { projectId: filter.projectId } : {}),
        ...(filter.tagId ? { tags: { some: { tagId: filter.tagId, organizationId } } } : {}),
        ...afterCursor(decodeCursor(page.cursor))
      },
      include: withTags,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1
    })
    return toPage(rows, page.limit, toAsset)
  }

  async update(organizationId: string, asset: AssetSnapshot): Promise<boolean> {
    return prisma.$transaction(async tx => {
      const result = await tx.asset.updateMany({
        where: { id: asset.id, organizationId },
        data: { title: asset.title, projectId: asset.projectId, updatedAt: asset.updatedAt }
      })
      if (result.count !== 1) return false
      await tx.assetTag.deleteMany({ where: { assetId: asset.id, organizationId, tagId: { notIn: asset.tagIds } } })
      await tx.assetTag.createMany({
        data: asset.tagIds.map(tagId => ({ assetId: asset.id, tagId, organizationId, userId: asset.userId })),
        skipDuplicates: true
      })
      return true
    })
  }

  async remove(organizationId: string, id: string): Promise<AssetVersionSnapshot[] | null> {
    return prisma.$transaction(async tx => {
      const versions = await tx.assetVersion.findMany({ where: { assetId: id, organizationId } })
      const result = await tx.asset.deleteMany({ where: { id, organizationId } })
      return result.count === 1 ? versions.map(toVersion) : null
    })
  }

  async ownsReferences(organizationId: string, projectId: string | null, tagIds: string[]): Promise<boolean> {
    const [projects, tags] = await Promise.all([
      projectId ? prisma.project.count({ where: { id: projectId, organizationId } }) : 1,
      tagIds.length > 0 ? prisma.tag.count({ where: { id: { in: tagIds }, organizationId } }) : 0
    ])
    return projects === 1 && tags === new Set(tagIds).size
  }
}

@Injectable()
export class PrismaJobRepository implements JobRepository {
  async find(organizationId: string, id: string): Promise<JobSnapshot | null> {
    const row = await prisma.job.findFirst({ where: { id, organizationId } })
    return row ? toJob(row) : null
  }

  async list(organizationId: string, filter: JobFilter, page: PageRequest): Promise<Page<JobSnapshot>> {
    const rows = await prisma.job.findMany({
      where: {
        organizationId,
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.assetId ? { assetId: filter.assetId } : {}),
        ...afterCursor(decodeCursor(page.cursor))
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1
    })
    return toPage(rows, page.limit, toJob)
  }
}
