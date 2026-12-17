import type { JobError, JobStatus, JobType } from '@libs/asset-contract'

import { canTransitionJob } from '@libs/asset-contract'

import { ContentError } from './content.error'

export interface JobSnapshot {
  id: string
  organizationId: string
  userId: string
  type: JobType
  status: JobStatus
  progress: number
  assetId: string | null
  parentRunId: string | null
  attempts: number
  error: JobError | null
  createdAt: Date
  updatedAt: Date
  startedAt: Date | null
  finishedAt: Date | null
}

export interface NewJob {
  id: string
  organizationId: string
  userId: string
  type: JobType
  assetId: string | null
  now: Date
}

export class Job {
  private constructor(private readonly state: JobSnapshot) {}

  static restore(state: JobSnapshot): Job {
    return new Job({ ...state })
  }

  static queue(input: NewJob): Job {
    return new Job({
      id: input.id,
      organizationId: input.organizationId,
      userId: input.userId,
      type: input.type,
      status: 'queued',
      progress: 0,
      assetId: input.assetId,
      parentRunId: null,
      attempts: 0,
      error: null,
      createdAt: input.now,
      updatedAt: input.now,
      startedAt: null,
      finishedAt: null
    })
  }

  start(now: Date): Job {
    return this.move('running', now, {
      attempts: this.state.attempts + 1,
      startedAt: now,
      finishedAt: null,
      error: null,
      progress: 0
    })
  }

  advance(progress: number, now: Date): Job {
    if (this.state.status !== 'running') throw new ContentError('conflict', 'job_not_running')
    if (!Number.isInteger(progress) || progress < 0 || progress > 100)
      throw new ContentError('invalid', 'invalid_progress')
    // Progress never moves backwards within an attempt.
    return new Job({ ...this.state, progress: Math.max(this.state.progress, progress), updatedAt: now })
  }

  succeed(now: Date): Job {
    return this.move('succeeded', now, { progress: 100, finishedAt: now, error: null })
  }

  fail(error: JobError, now: Date): Job {
    return this.move('failed', now, { finishedAt: now, error })
  }

  retry(now: Date): Job {
    return this.move('queued', now, { finishedAt: null, error: null, progress: 0 })
  }

  snapshot(): JobSnapshot {
    return { ...this.state }
  }

  private move(to: JobStatus, now: Date, patch: Partial<JobSnapshot>): Job {
    if (!canTransitionJob(this.state.status, to)) {
      throw new ContentError('conflict', `job_${this.state.status}_to_${to}`)
    }
    return new Job({ ...this.state, ...patch, status: to, updatedAt: now })
  }
}
