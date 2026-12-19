import type { SharedIntake } from './shared-items'
import type { SharePayload } from 'expo-sharing'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { randomUUID } from 'expo-crypto'
import { File, Paths } from 'expo-file-system'
import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing'
import { AppState } from 'react-native'

import { contentRequests } from '@libs/api-client'
import { logger } from '@libs/common'

import { api } from '~/lib/api'

import { fileCandidate } from './file-upload'
import { useProduct } from './product-provider'
import { sortShared } from './shared-items'

const currentDate = () => new Date()
const pad = (value: number) => String(value).padStart(2, '0')

/** 分享来的纯文字存成的文件名，带上保存时刻。 */
export function noteName(at: Date, index: number): string {
  const day = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}`
  const time = `${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`
  return `note-${day}-${time}${index > 0 ? `-${index + 1}` : ''}.txt`
}

const sameShare = (a: readonly SharePayload[], b: readonly SharePayload[]) =>
  a.length === b.length &&
  a.every((item, index) => item.value === b[index]?.value && item.shareType === b[index]?.shareType)

function read(): SharePayload[] {
  try {
    return getSharedPayloads()
  } catch (error) {
    logger.error('Failed to read what was shared', error)
    return []
  }
}

/**
 * 进入登录后的页面时，如果系统里还留着一次没处理的分享（例如分享时还没登录，或上次没保存就退出了），
 * 带用户去保存页。已经在保存页时不动。
 */
export function usePendingShare(pathname: string, open: () => void) {
  const checked = useRef(false)
  useEffect(() => {
    if (checked.current) return
    checked.current = true
    if (!pathname.endsWith('/share') && read().length > 0) open()
  }, [open, pathname])
}

/**
 * 别的 App 分享给 Postfly 的内容（C-3.1 至 C-3.3）。保存时：文件进上传队列，链接交给服务端
 * 后台解析，纯文字存成文本文件上传，三者的来源都记为「分享」。保存或放弃后清掉系统里的这次分享。
 */
export function useShareIntake(now: () => Date = currentDate) {
  const { organizationId, uploads } = useProduct()
  const { start } = uploads
  const [payloads, setPayloads] = useState<SharePayload[]>(read)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  // 每条链接的任务编号只生成一次：保存失败后重试，服务端认得是同一次请求，不会收两份。
  const linkIds = useRef(new Map<string, string>())

  // 应用在后台时又收到一次分享：回到前台时换成新的内容。
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') return
      const next = read()
      setPayloads(current => (sameShare(current, next) ? current : next))
    })
    return () => subscription.remove()
  }, [])

  const intake: SharedIntake = useMemo(() => sortShared(payloads), [payloads])

  const dismiss = useCallback(() => {
    try {
      clearSharedPayloads()
    } catch (error) {
      logger.error('Failed to clear what was shared', error)
    }
    linkIds.current.clear()
    setPayloads([])
    setFailed(false)
  }, [])

  const save = useCallback(
    async (projectId: string | null): Promise<boolean> => {
      setSaving(true)
      setFailed(false)
      try {
        // 先发链接：它们可能因为网络失败，失败时什么都还没入队，用户可以原样再试。
        for (const link of intake.links) {
          let id = linkIds.current.get(link.url)
          if (!id) {
            id = randomUUID()
            linkIds.current.set(link.url, id)
          }
          await contentRequests.ingestUrl(api, {
            organizationId,
            id,
            url: link.url,
            ...(link.title ? { sourceTitle: link.title } : {}),
            ...(projectId ? { projectId } : {})
          })
        }
        const at = now()
        const notes = intake.notes.map((text, index) => {
          const name = noteName(at, index)
          const file = new File(Paths.cache, name)
          file.create({ overwrite: true })
          file.writeSync(text)
          return fileCandidate({ uri: file.uri, name, mime: 'text/plain', source: 'share' })
        })
        const candidates = [...intake.files.map(fileCandidate), ...notes]
        if (candidates.length > 0) start(candidates, projectId ? { projectId } : {})
        dismiss()
        return true
      } catch (error) {
        logger.error('Failed to save what was shared', error)
        setFailed(true)
        return false
      } finally {
        setSaving(false)
      }
    },
    [dismiss, intake, now, organizationId, start]
  )

  return { intake, saving, failed, save, dismiss }
}
