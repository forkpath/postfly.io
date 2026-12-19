import type { UploadSessionStore } from '~/domain/content/content.ports'
import type { UploadSession } from '~/domain/content/upload-session'

import { Inject, Injectable } from '@nestjs/common'

import { z } from 'zod'

import { assetSourceSchema } from '@libs/asset-contract'
import { RedisService } from '@libs/server-redis'

const sessionSchema = z.strictObject({
  id: z.uuid(),
  organizationId: z.string().min(1),
  userId: z.string().min(1),
  assetId: z.uuid(),
  versionId: z.uuid(),
  storageKey: z.string().min(1),
  storageUploadId: z.string().min(1),
  filename: z.string().min(1),
  mime: z.string().min(1),
  sizeBytes: z.number().int().positive(),
  partSize: z.number().int().positive(),
  partCount: z.number().int().positive(),
  title: z.string().min(1),
  projectId: z.uuid().nullable(),
  tagIds: z.array(z.uuid()),
  source: assetSourceSchema,
  sourceUrl: z.string().nullable(),
  sourceTitle: z.string().nullable().default(null),
  expiresAt: z.coerce.date(),
  completed: z.strictObject({ assetId: z.uuid(), jobId: z.uuid() }).nullable()
})

/** Completed sessions stay briefly so a retried completion returns the same asset. */
const COMPLETED_TTL_SECONDS = 60 * 60

function key(id: string): string {
  return `content:upload:${id}`
}

@Injectable()
export class RedisUploadSessionStore implements UploadSessionStore {
  constructor(@Inject(RedisService) private readonly redis: RedisService) {}

  async save(session: UploadSession): Promise<void> {
    const ttl = session.completed
      ? COMPLETED_TTL_SECONDS
      : Math.max(1, Math.ceil((session.expiresAt.getTime() - Date.now()) / 1000))
    await this.redis.client.set(key(session.id), JSON.stringify(session), 'EX', ttl)
  }

  async find(id: string): Promise<UploadSession | null> {
    const raw = await this.redis.client.get(key(id))
    if (!raw) return null
    const session = sessionSchema.parse(JSON.parse(raw))
    // A completed session outlives its upload window only to answer retries.
    return session.completed ? { ...session, expiresAt: new Date(8.64e15) } : session
  }
}
