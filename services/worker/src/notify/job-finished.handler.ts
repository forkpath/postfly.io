import { randomUUID } from 'node:crypto'
import type { PushMessage, PushSender } from './push-sender'
import type { JobFinishedStatus, JobType, NotificationKind } from '@libs/asset-contract'
import type { EventEnvelopeV1 } from '@libs/platform-contract'

import { Inject, Injectable, Logger } from '@nestjs/common'

import {
  JOB_FINISHED_EVENT,
  jobFinishedPayloadSchema,
  NOTIFICATION_TITLE_MAX_LENGTH,
  pushLocaleOf
} from '@libs/asset-contract'
import { PrismaService } from '@libs/pg-dao'

import { PlatformHandlerRegistry } from '~/app/platform-handler.registry'
import { PermanentJobError } from '~/jobs/job.error'

import { PUSH_SENDER } from './push-sender'
import { pushText } from './push-text'

export type JobFinishedOutcome = 'notified' | 'duplicate' | 'skipped' | 'superseded' | 'missing'

/**
 * Whether the owner is told that this job ended. A shared link is announced once, where its chain
 * ends: a link to an image ends with `ingest.url`; a page goes on to `ingest.web`, which makes
 * the document. A failure is announced wherever it happens. A page clipped by the extension is
 * not announced: the person is looking at the result in the browser.
 */
export function shouldNotify(
  job: { type: JobType; status: JobFinishedStatus },
  asset: { type: string; source: string } | null
): boolean {
  if (job.type === 'ingest.video') return true
  if (job.type === 'ingest.url') return job.status === 'failed' || asset?.type === 'image'
  if (job.type === 'ingest.web') return asset?.source === 'share'
  return false
}

function titleOf(asset: { title: string } | null, input: unknown): string | null {
  const fields = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const named = [asset?.title, fields['sourceTitle'], fields['url']].find(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  )
  return named ? named.trim().slice(0, NOTIFICATION_TITLE_MAX_LENGTH) : null
}

/**
 * Follows `job.finished`: writes the notification the apps list and pushes it to the owner's
 * phones. There is one notification per job and outcome whatever is delivered: the row is unique
 * on both, and the push goes out only while the row has not been marked as pushed.
 */
@Injectable()
export class JobFinishedHandler {
  private readonly logger = new Logger(JobFinishedHandler.name)

  constructor(
    private readonly prisma: PrismaService,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
    registry: PlatformHandlerRegistry
  ) {
    registry.register<unknown>(JOB_FINISHED_EVENT, 1, async envelope => {
      await this.handle(envelope)
    })
  }

  async handle(envelope: EventEnvelopeV1<unknown>, now = new Date()): Promise<JobFinishedOutcome> {
    const payload = jobFinishedPayloadSchema.safeParse(envelope.payload)
    const organizationId = envelope.actor.organizationId
    if (!payload.success || !organizationId) {
      throw new PermanentJobError('invalid_payload', 'job.finished payload is invalid')
    }
    const { jobId, type, status } = payload.data

    // The organization comes from the envelope, never from the job id alone.
    const job = await this.prisma.job.findFirst({
      where: { id: jobId, organizationId },
      select: { id: true, userId: true, status: true, assetId: true, input: true, error: true }
    })
    if (!job) return 'missing'
    // Queued again since this message was sent: its next ending has its own message.
    if (job.status !== status) return 'superseded'

    const asset = job.assetId
      ? await this.prisma.asset.findFirst({
          where: { id: job.assetId, organizationId },
          select: { type: true, source: true, title: true }
        })
      : null
    if (!shouldNotify({ type, status }, asset)) return 'skipped'

    const kind: NotificationKind = status === 'succeeded' ? 'job.succeeded' : 'job.failed'
    const title = titleOf(asset, job.input)
    const errorCode = status === 'failed' ? ((job.error as { code?: string } | null)?.code ?? null) : null
    await this.prisma.notification.createMany({
      data: [
        {
          id: randomUUID(),
          organizationId,
          userId: job.userId,
          kind,
          jobId: job.id,
          jobType: type,
          assetId: job.assetId,
          title,
          errorCode,
          createdAt: now
        }
      ],
      skipDuplicates: true
    })
    const row = await this.prisma.notification.findFirst({
      where: { jobId: job.id, kind, organizationId },
      select: { id: true, pushedAt: true }
    })
    if (!row) return 'missing'
    if (row.pushedAt) return 'duplicate'

    await this.push(job.userId, {
      kind,
      type,
      title,
      data: {
        notificationId: row.id,
        kind,
        jobId: job.id,
        organizationId,
        ...(job.assetId ? { assetId: job.assetId } : {})
      }
    })
    // Guarded by the unset mark, so two deliveries racing here still count one push as done.
    const marked = await this.prisma.notification.updateMany({
      where: { id: row.id, pushedAt: null },
      data: { pushedAt: now }
    })
    return marked.count === 1 ? 'notified' : 'duplicate'
  }

  private async push(
    userId: string,
    notice: { kind: NotificationKind; type: JobType; title: string | null; data: Record<string, string> }
  ): Promise<void> {
    if (!this.sender.enabled) return
    const devices = await this.prisma.pushDevice.findMany({ where: { userId }, select: { token: true, locale: true } })
    if (devices.length === 0) return
    const messages: PushMessage[] = devices.map(device => ({
      to: device.token,
      ...pushText(pushLocaleOf(device.locale), notice.kind, notice.type, notice.title),
      data: notice.data
    }))
    const { unregistered } = await this.sender.send(messages)
    if (unregistered.length === 0) return
    // Only this person's tokens: a token that moved to someone else since is theirs to keep.
    await this.prisma.pushDevice.deleteMany({ where: { userId, token: { in: unregistered } } })
    this.logger.log(`Forgot ${unregistered.length} push token(s) the push service no longer knows`)
  }
}
