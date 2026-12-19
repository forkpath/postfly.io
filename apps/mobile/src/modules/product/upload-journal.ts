import type { LocalFile } from './file-upload'
import type { PendingUpload, UploadJournal } from '@libs/api-client'

import AsyncStorage from '@react-native-async-storage/async-storage'

import { logger } from '@libs/common'

import { fileCandidate } from './file-upload'

/** 服务端的上传会话保留 24 小时；更早的记录接不上了，不再尝试。 */
export const UPLOAD_JOURNAL_MAX_AGE_MS = 24 * 60 * 60 * 1000

interface JournalRecord extends LocalFile {
  uploadId: string
  size: number
  projectId?: string | null
  tagIds?: string[]
  startedAt: number
}

const storageKey = (organizationId: string) => `postfly.uploads.${organizationId}`

function isRecord(value: unknown): value is JournalRecord {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.uploadId === 'string' &&
    typeof record.uri === 'string' &&
    typeof record.name === 'string' &&
    typeof record.mime === 'string' &&
    typeof record.size === 'number' &&
    typeof record.startedAt === 'number'
  )
}

async function read(organizationId: string): Promise<JournalRecord[]> {
  const stored = await AsyncStorage.getItem(storageKey(organizationId))
  if (!stored) return []
  try {
    const parsed: unknown = JSON.parse(stored)
    return Array.isArray(parsed) ? parsed.filter(isRecord) : []
  } catch {
    // 读不懂的内容当作没有，下一次写入会覆盖它。
    return []
  }
}

async function write(organizationId: string, records: JournalRecord[]): Promise<void> {
  if (records.length === 0) await AsyncStorage.removeItem(storageKey(organizationId))
  else await AsyncStorage.setItem(storageKey(organizationId), JSON.stringify(records))
}

/**
 * 把正在进行的上传记在本机（C-2.3）。应用被系统结束后，iOS 仍可能把文件发完；
 * 下次打开时从这里取回记录接着做：文件已经发完的直接入库，没发完的重新发送。
 * 只记文件在本机的位置和上传编号，不记文件内容。
 */
export function createUploadJournal(now: () => number = Date.now): UploadJournal {
  // 读出、修改、写回要一个接一个做，否则两个同时开始的上传会互相覆盖。
  let queue: Promise<unknown> = Promise.resolve()
  const change = (organizationId: string, apply: (records: JournalRecord[]) => JournalRecord[]) => {
    const next = queue.then(async () => write(organizationId, apply(await read(organizationId))))
    queue = next.catch(error => logger.error('Failed to update the upload journal', error))
    return next
  }

  return {
    async load(organizationId) {
      let pending: PendingUpload[] = []
      await change(organizationId, records => {
        const fresh = records.filter(record => now() - record.startedAt < UPLOAD_JOURNAL_MAX_AGE_MS)
        pending = fresh.map(record => ({
          uploadId: record.uploadId,
          candidate: fileCandidate(record),
          destination: { projectId: record.projectId, tagIds: record.tagIds }
        }))
        return fresh
      })
      return pending
    },
    started(organizationId, { uploadId, candidate, destination }) {
      const local = (candidate as { local?: LocalFile }).local
      // 不是本机文件的上传（没有可以记下的位置）接不上，不记。
      if (!local) return
      void change(organizationId, records => [
        ...records.filter(record => record.uploadId !== uploadId),
        {
          uploadId,
          uri: local.uri,
          name: candidate.name,
          mime: candidate.mime,
          size: candidate.size,
          source: local.source,
          projectId: destination.projectId,
          tagIds: destination.tagIds,
          startedAt: now()
        }
      ]).catch(() => undefined)
    },
    ended(organizationId, uploadId) {
      void change(organizationId, records => records.filter(record => record.uploadId !== uploadId)).catch(
        () => undefined
      )
    }
  }
}
