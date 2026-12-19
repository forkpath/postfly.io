import type { JobError, JobType } from '@libs/asset-contract'
import type { AssetSnapshot, AssetVersionSnapshot } from '~/domain/content/asset.entity'
import type {
  AssetFilter,
  AssetRepository,
  JobFilter,
  JobRepository,
  JobView,
  Page,
  PageRequest,
  UsageRow
} from '~/domain/content/content.ports'
import type { JobSnapshot } from '~/domain/content/job.entity'

import { Injectable } from '@nestjs/common'

import { jobErrorSchema, jobTypeSchema } from '@libs/asset-contract'
import { Prisma, prisma } from '@libs/pg-dao'

import { afterCursor, decodeCursor, toPage } from './cursor'

type AssetRow = Prisma.AssetGetPayload<{
  include: { tags: { select: { tagId: true } }; versions: { select: { storageKey: true } } }
}>
type VersionRow = Prisma.AssetVersionGetPayload<object>
type JobRow = Prisma.JobGetPayload<object>

/** Tags plus the newest thumbnail rendition, the only version a list needs. */
export const withTags = {
  tags: { select: { tagId: true }, orderBy: { createdAt: 'asc' } },
  versions: {
    where: { kind: 'rendition', params: { path: ['role'], equals: 'thumbnail' } },
    select: { storageKey: true },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 1
  }
} satisfies Prisma.AssetInclude

export function toAsset(row: AssetRow): AssetSnapshot {
  return {
    id: row.id,
    organizationId: row.organizationId,
    userId: row.userId,
    type: row.type,
    title: row.title,
    projectId: row.projectId,
    source: row.source,
    sourceUrl: row.sourceUrl,
    sourceTitle: row.sourceTitle,
    status: row.status,
    mime: row.mime,
    sizeBytes: Number(row.sizeBytes),
    durationMs: row.durationMs,
    width: row.width,
    height: row.height,
    tagIds: row.tags.map(tag => tag.tagId),
    duplicateOfId: row.duplicateOfId,
    thumbnailKey: row.versions[0]?.storageKey ?? null,
    deletedAt: row.deletedAt,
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

function matching(organizationId: string, filter: AssetFilter): Prisma.AssetWhereInput {
  return {
    organizationId,
    deletedAt: filter.trashed ? { not: null } : null,
    ...(filter.types ? { type: { in: filter.types } } : {}),
    ...(filter.projectId === undefined ? {} : { projectId: filter.projectId }),
    ...(filter.createdFrom || filter.createdTo
      ? {
          createdAt: {
            ...(filter.createdFrom ? { gte: filter.createdFrom } : {}),
            ...(filter.createdTo ? { lt: filter.createdTo } : {})
          }
        }
      : {}),
    ...(filter.q
      ? { OR: [{ title: { contains: filter.q, mode: 'insensitive' } }, { id: { in: filter.searchIds ?? [] } }] }
      : {}),
    // One condition per tag: the asset must carry every one of them.
    AND: (filter.tagIds ?? []).map(tagId => ({ tags: { some: { tagId, organizationId } } }))
  }
}

type Tx = Prisma.TransactionClient

/** Ids among `ids` that belong to the organization and are live (or trashed, when asked). */
async function idsIn(tx: Tx, organizationId: string, ids: string[], trashed: boolean): Promise<string[]> {
  const rows = await tx.asset.findMany({
    where: { id: { in: ids }, organizationId, deletedAt: trashed ? { not: null } : null },
    select: { id: true }
  })
  return rows.map(row => row.id)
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
          sourceTitle: asset.sourceTitle,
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

  async usage(organizationId: string): Promise<UsageRow[]> {
    // One pass over the organization's assets; versions are summed per asset first so the join cannot multiply counts.
    const rows = await prisma.$queryRaw<
      Array<{ type: UsageRow['type']; count: bigint; trashed: bigint; bytes: bigint }>
    >`
      SELECT a."type"::text AS "type",
             COUNT(*) FILTER (WHERE a."deleted_at" IS NULL) AS "count",
             COUNT(*) FILTER (WHERE a."deleted_at" IS NOT NULL) AS "trashed",
             COALESCE(SUM(v."bytes"), 0)::bigint AS "bytes"
      FROM "content"."asset" a
      LEFT JOIN (
        SELECT "asset_id", SUM("size_bytes") AS "bytes"
        FROM "content"."asset_version"
        WHERE "organization_id" = ${organizationId}
        GROUP BY "asset_id"
      ) v ON v."asset_id" = a."id"
      WHERE a."organization_id" = ${organizationId}
      GROUP BY a."type"`
    return rows.map(row => ({
      type: row.type,
      count: Number(row.count),
      trashed: Number(row.trashed),
      bytes: Number(row.bytes)
    }))
  }

  async listVersions(organizationId: string, assetId: string): Promise<AssetVersionSnapshot[]> {
    const rows = await prisma.assetVersion.findMany({
      where: { assetId, organizationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
    })
    return rows.map(toVersion)
  }

  async findVersion(organizationId: string, assetId: string, versionId: string): Promise<AssetVersionSnapshot | null> {
    const row = await prisma.assetVersion.findFirst({ where: { id: versionId, assetId, organizationId } })
    return row ? toVersion(row) : null
  }

  async list(organizationId: string, filter: AssetFilter, page: PageRequest): Promise<Page<AssetSnapshot>> {
    const where = matching(organizationId, filter)
    const rows = await prisma.asset.findMany({
      where: { ...where, AND: [...(where.AND as Prisma.AssetWhereInput[]), afterCursor(decodeCursor(page.cursor))] },
      include: withTags,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1
    })
    return toPage(rows, page.limit, toAsset)
  }

  async update(organizationId: string, asset: AssetSnapshot): Promise<boolean> {
    return prisma.$transaction(async tx => {
      const result = await tx.asset.updateMany({
        where: { id: asset.id, organizationId, deletedAt: null },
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

  async move(organizationId: string, ids: string[], projectId: string | null, now: Date): Promise<string[]> {
    return prisma.$transaction(async tx => {
      const live = await idsIn(tx, organizationId, ids, false)
      await tx.asset.updateMany({
        where: { id: { in: live }, organizationId },
        data: { projectId, updatedAt: now }
      })
      return live
    })
  }

  async addTags(organizationId: string, userId: string, ids: string[], tagIds: string[], now: Date): Promise<string[]> {
    return prisma.$transaction(async tx => {
      const live = await idsIn(tx, organizationId, ids, false)
      await tx.assetTag.createMany({
        data: live.flatMap(assetId => tagIds.map(tagId => ({ assetId, tagId, organizationId, userId }))),
        skipDuplicates: true
      })
      await tx.asset.updateMany({ where: { id: { in: live }, organizationId }, data: { updatedAt: now } })
      return live
    })
  }

  async removeTags(organizationId: string, ids: string[], tagIds: string[], now: Date): Promise<string[]> {
    return prisma.$transaction(async tx => {
      const live = await idsIn(tx, organizationId, ids, false)
      await tx.assetTag.deleteMany({ where: { assetId: { in: live }, tagId: { in: tagIds }, organizationId } })
      await tx.asset.updateMany({ where: { id: { in: live }, organizationId }, data: { updatedAt: now } })
      return live
    })
  }

  async trash(organizationId: string, ids: string[], now: Date): Promise<string[]> {
    return prisma.$transaction(async tx => {
      const live = await idsIn(tx, organizationId, ids, false)
      await tx.asset.updateMany({
        where: { id: { in: live }, organizationId, deletedAt: null },
        data: { deletedAt: now, updatedAt: now }
      })
      return live
    })
  }

  async restore(organizationId: string, ids: string[], now: Date): Promise<string[]> {
    return prisma.$transaction(async tx => {
      const trashed = await idsIn(tx, organizationId, ids, true)
      await tx.asset.updateMany({
        where: { id: { in: trashed }, organizationId },
        data: { deletedAt: null, updatedAt: now }
      })
      return trashed
    })
  }

  async purge(organizationId: string, ids: string[]): Promise<{ ids: string[]; versions: AssetVersionSnapshot[] }> {
    return prisma.$transaction(async tx => {
      const trashed = await idsIn(tx, organizationId, ids, true)
      const versions = await tx.assetVersion.findMany({ where: { assetId: { in: trashed }, organizationId } })
      await tx.asset.deleteMany({ where: { id: { in: trashed }, organizationId, deletedAt: { not: null } } })
      return { ids: trashed, versions: versions.map(toVersion) }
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

const jobInclude = { asset: { select: { title: true } } } as const

function toJobView(row: Prisma.JobGetPayload<{ include: typeof jobInclude }>): JobView {
  return { ...toJob(row), assetTitle: row.asset?.title ?? null }
}

@Injectable()
export class PrismaJobRepository implements JobRepository {
  async find(organizationId: string, id: string): Promise<JobView | null> {
    const row = await prisma.job.findFirst({ where: { id, organizationId }, include: jobInclude })
    return row ? toJobView(row) : null
  }

  async createQueued(
    job: JobSnapshot,
    input: Readonly<Record<string, unknown>>
  ): Promise<'created' | 'exists' | 'taken'> {
    const mine = (row: { organizationId: string; userId: string; type: string }) =>
      row.organizationId === job.organizationId && row.userId === job.userId && row.type === job.type
        ? 'exists'
        : 'taken'
    const select = { organizationId: true, userId: true, type: true } as const
    const existing = await prisma.job.findUnique({ where: { id: job.id }, select })
    if (existing) return mine(existing)
    try {
      await prisma.job.create({
        data: {
          id: job.id,
          organizationId: job.organizationId,
          userId: job.userId,
          type: job.type,
          status: job.status,
          progress: job.progress,
          assetId: job.assetId,
          attempts: job.attempts,
          input: input as Prisma.InputJsonObject,
          createdAt: job.createdAt,
          updatedAt: job.updatedAt
        }
      })
      return 'created'
    } catch (error) {
      // Two copies of the same request raced; the other one created the row.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error
      const winner = await prisma.job.findUnique({ where: { id: job.id }, select })
      if (!winner) throw error
      return mine(winner)
    }
  }

  async requeue(job: JobSnapshot): Promise<boolean> {
    return prisma.$transaction(async tx => {
      const moved = await tx.job.updateMany({
        where: { id: job.id, organizationId: job.organizationId, status: 'failed' },
        data: {
          status: job.status,
          progress: job.progress,
          error: Prisma.DbNull,
          finishedAt: job.finishedAt,
          updatedAt: job.updatedAt
        }
      })
      if (moved.count !== 1) return false
      // The worker keeps a record of every job message it has finished with and ignores repeats.
      // A retry is a deliberate repeat, so that record goes; the message is sent again under the job's id.
      await tx.inboxMessage.deleteMany({ where: { messageId: job.id } })
      // The ingest job marks its asset failed when it gives up; with the job queued again it is being worked on.
      if (job.assetId && job.type === 'media.extract-metadata') {
        await tx.asset.updateMany({
          where: { id: job.assetId, organizationId: job.organizationId, status: 'failed' },
          data: { status: 'processing' }
        })
      }
      return true
    })
  }

  async list(organizationId: string, filter: JobFilter, page: PageRequest): Promise<Page<JobView>> {
    const rows = await prisma.job.findMany({
      where: {
        organizationId,
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.assetId ? { assetId: filter.assetId } : {}),
        ...afterCursor(decodeCursor(page.cursor))
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1,
      include: jobInclude
    })
    return toPage(rows, page.limit, toJobView)
  }
}
