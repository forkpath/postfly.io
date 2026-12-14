import type { JobError, JobStatus } from '@libs/asset-contract'

import { Injectable } from '@nestjs/common'

import { Prisma, PrismaService } from '@libs/pg-dao'

export interface JobRow {
  id: string
  organizationId: string
  userId: string
  type: string
  status: JobStatus
  progress: number
  assetId: string | null
  error: JobError | null
  attempts: number
  updatedAt: Date
}

const select = {
  id: true,
  organizationId: true,
  userId: true,
  type: true,
  status: true,
  progress: true,
  assetId: true,
  error: true,
  attempts: true,
  updatedAt: true
} as const

function toRow(row: Prisma.JobGetPayload<{ select: typeof select }>): JobRow {
  return { ...row, error: (row.error as JobError | null) ?? null }
}

/** Every write is guarded by the status it expects, so a late or duplicate delivery cannot move a job backwards. */
@Injectable()
export class JobStore {
  constructor(private readonly prisma: PrismaService) {}

  async find(organizationId: string, id: string): Promise<JobRow | null> {
    const row = await this.prisma.job.findFirst({ where: { id, organizationId }, select })
    return row ? toRow(row) : null
  }

  /** queued -> running, or running -> running when a crashed attempt is redelivered. */
  async start(id: string, now: Date): Promise<JobRow | null> {
    return this.move(id, ['queued', 'running'], {
      status: 'running',
      attempts: { increment: 1 },
      progress: 0,
      startedAt: now,
      finishedAt: null,
      error: Prisma.DbNull
    })
  }

  async progress(id: string, progress: number): Promise<JobRow | null> {
    const value = Math.max(0, Math.min(99, Math.round(progress)))
    const updated = await this.prisma.job.updateMany({
      where: { id, status: 'running', progress: { lt: value } },
      data: { progress: value }
    })
    return updated.count === 1 ? this.byId(id) : null
  }

  async succeed(id: string, now: Date): Promise<JobRow | null> {
    return this.move(id, ['running'], { status: 'succeeded', progress: 100, finishedAt: now, error: Prisma.DbNull })
  }

  /** A failed attempt returns to `queued` while retries remain, and ends in `failed` otherwise. */
  async fail(id: string, error: JobError, final: boolean, now: Date): Promise<JobRow | null> {
    return this.move(id, ['running'], {
      status: final ? 'failed' : 'queued',
      finishedAt: final ? now : null,
      error
    })
  }

  /** Jobs still queued long after they were created or last retried: their message was probably lost. */
  async stale(before: Date, limit: number): Promise<JobRow[]> {
    const rows = await this.prisma.job.findMany({
      where: { status: 'queued', updatedAt: { lt: before } },
      orderBy: { updatedAt: 'asc' },
      take: limit,
      select
    })
    return rows.map(toRow)
  }

  /** Claims one stale job for re-delivery; false when another scheduler or a worker got there first. */
  async touch(job: JobRow, now: Date): Promise<boolean> {
    const updated = await this.prisma.job.updateMany({
      where: { id: job.id, status: 'queued', updatedAt: job.updatedAt },
      data: { updatedAt: now }
    })
    return updated.count === 1
  }

  private async move(id: string, from: JobStatus[], data: Prisma.JobUpdateManyMutationInput): Promise<JobRow | null> {
    const updated = await this.prisma.job.updateMany({ where: { id, status: { in: from } }, data })
    return updated.count === 1 ? this.byId(id) : null
  }

  private async byId(id: string): Promise<JobRow | null> {
    const row = await this.prisma.job.findUnique({ where: { id }, select })
    return row ? toRow(row) : null
  }
}
