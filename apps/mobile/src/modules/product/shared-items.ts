import type { LocalFile } from './file-upload'
import type { SharePayload } from 'expo-sharing'

import { describePickedAsset } from './picked-asset'

/** 分享进来的一条链接；`title` 是分享时附带的文字（没有时为空）。 */
export interface SharedLink {
  url: string
  title: string | null
}

/** 一次分享里的内容，按处理方式分开：文件直接上传，链接交给服务端解析，纯文字存成文本。 */
export interface SharedIntake {
  files: LocalFile[]
  links: SharedLink[]
  notes: string[]
}

export const EMPTY_INTAKE: SharedIntake = { files: [], links: [], notes: [] }

// 网址到空白、引号或中文标点为止：中文里网址后面常常直接跟着逗号、句号，不带空格。
const WEB_LINK = /https?:\/\/[^\s<>"'\u3000-\u303f\uff00-\uffef]+/i
const TITLE_MAX_LENGTH = 200

const isWebLink = (value: string) => /^https?:\/\//i.test(value)

/** 文字里有网址（很多 App 分享的是「标题 + 网址」）就当链接，其余文字当标题；没有网址就是一段笔记。 */
function fromText(text: string): { link: SharedLink } | { note: string } | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  const match = WEB_LINK.exec(trimmed)
  if (!match) return { note: trimmed }
  // 句子末尾的标点不属于网址。
  const url = match[0].replace(/[.,;:!?)\]}，。；：！？）】]+$/u, '')
  const title = trimmed.replace(match[0], ' ').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX_LENGTH)
  return { link: { url, title: title || null } }
}

/**
 * 把系统交来的分享内容整理成要做的事（C-3.1 至 C-3.3）。同一条链接只留一次；
 * 认不出的内容（不是网页地址的链接）略过。
 */
export function sortShared(payloads: readonly SharePayload[]): SharedIntake {
  const intake: SharedIntake = { files: [], links: [], notes: [] }
  const addLink = (link: SharedLink) => {
    if (!intake.links.some(existing => existing.url === link.url)) intake.links.push(link)
  }
  for (const payload of payloads) {
    const value = payload.value.trim()
    if (!value) continue
    if (payload.shareType === 'text') {
      const read = fromText(value)
      if (read && 'link' in read) addLink(read.link)
      else if (read) intake.notes.push(read.note)
      continue
    }
    if (payload.shareType === 'url') {
      if (isWebLink(value)) {
        addLink({ url: value, title: null })
        continue
      }
      // 「文件」App 等把文件当作地址分享：按文件处理。其余协议不认识，略过。
      if (!value.startsWith('file://')) continue
    }
    intake.files.push({
      uri: value,
      source: 'share',
      ...describePickedAsset({
        uri: value,
        mimeType: payload.shareType === 'url' ? null : payload.mimeType,
        type: payload.shareType === 'video' ? 'video' : null
      })
    })
  }
  return intake
}

export function intakeCount(intake: SharedIntake): number {
  return intake.files.length + intake.links.length + intake.notes.length
}
