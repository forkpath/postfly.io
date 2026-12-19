import { randomUUID } from 'node:crypto'
import type {
  NotificationRepository,
  NotificationView,
  Page,
  PageRequest,
  PushDeviceRecord,
  PushDeviceRepository
} from '~/domain/content/content.ports'

import { Injectable } from '@nestjs/common'

import { jobTypeSchema, notificationKindSchema } from '@libs/asset-contract'
import { Prisma, prisma } from '@libs/pg-dao'

import { afterCursor, decodeCursor, toPage } from './cursor'

type Row = Prisma.NotificationGetPayload<object>

function toView(row: Row): NotificationView {
  return {
    id: row.id,
    // A stored kind or type this code did not write must fail loudly, not be coerced.
    kind: notificationKindSchema.parse(row.kind),
    jobId: row.jobId,
    jobType: jobTypeSchema.parse(row.jobType),
    assetId: row.assetId,
    title: row.title,
    errorCode: row.errorCode,
    readAt: row.readAt,
    createdAt: row.createdAt
  }
}

@Injectable()
export class PrismaNotificationRepository implements NotificationRepository {
  async list(organizationId: string, userId: string, page: PageRequest): Promise<Page<NotificationView>> {
    const rows = await prisma.notification.findMany({
      where: { organizationId, userId, ...afterCursor(decodeCursor(page.cursor)) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit + 1
    })
    return toPage(rows, page.limit, toView)
  }

  unread(organizationId: string, userId: string): Promise<number> {
    return prisma.notification.count({ where: { organizationId, userId, readAt: null } })
  }

  async markRead(organizationId: string, userId: string, ids: readonly string[] | undefined, now: Date): Promise<void> {
    await prisma.notification.updateMany({
      where: { organizationId, userId, readAt: null, ...(ids ? { id: { in: [...ids] } } : {}) },
      data: { readAt: now }
    })
  }
}

@Injectable()
export class PrismaPushDeviceRepository implements PushDeviceRepository {
  async save(device: PushDeviceRecord, now: Date): Promise<void> {
    const data = { userId: device.userId, platform: device.platform, locale: device.locale, updatedAt: now }
    await prisma.pushDevice.upsert({
      where: { token: device.token },
      create: { id: randomUUID(), token: device.token, createdAt: now, ...data },
      update: data
    })
  }

  async remove(userId: string, token: string): Promise<boolean> {
    const result = await prisma.pushDevice.deleteMany({ where: { userId, token } })
    return result.count === 1
  }
}
