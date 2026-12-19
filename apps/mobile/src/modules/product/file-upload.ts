import type { UploadCandidate, UploadPartTransport } from '@libs/api-client'

import { File, UploadType } from 'expo-file-system'

/** 交给系统发送的「分片」：本机上的一个文件。 */
export interface FilePart {
  upload: File['upload']
}

function header(headers: Record<string, string>, name: string): string | undefined {
  const key = Object.keys(headers).find(candidate => candidate.toLowerCase() === name)
  return key === undefined ? undefined : headers[key]
}

/**
 * 把整个文件交给系统发送到预签名地址。iOS 上走后台会话，应用切到后台、锁屏后系统继续发送；
 * 文件由原生层从磁盘读取，不进 JS 内存。系统只能发送整个文件，所以移动端按单分片上传（D-043）。
 */
export const fileUploadTransport: UploadPartTransport<unknown> = async ({ url, body, signal, onProgress }) => {
  const result = await (body as FilePart).upload(url, {
    httpMethod: 'PUT',
    uploadType: UploadType.BINARY_CONTENT,
    sessionType: 'background',
    signal,
    onProgress: ({ bytesSent }) => onProgress?.(bytesSent)
  })
  if (result.status < 200 || result.status >= 300) throw new Error(`HTTP ${result.status}`)
  const etag = header(result.headers, 'etag')
  if (!etag) throw new Error('Object storage did not return an ETag')
  return etag
}

export interface LocalFile {
  uri: string
  name: string
  mime: string
  /** 选择器报告的大小；没有时读文件本身的大小。 */
  size?: number | null
  /** 在应用里拍摄、录制的标成 `capture`，从别的 App 分享进来的标成 `share`；从相册或文件选的不标。 */
  source?: 'capture' | 'share'
}

/** 上传队列里的一项本机文件；`local` 留着，应用重启后凭它接着传。 */
export interface FileCandidate extends UploadCandidate {
  local: LocalFile
}

/** 把本机文件变成上传队列的一项。 */
export function fileCandidate(local: LocalFile): FileCandidate {
  const file = new File(local.uri)
  const size = local.size ?? file.size
  return {
    local,
    name: local.name,
    mime: local.mime,
    size,
    ...(local.source === 'capture' || local.source === 'share' ? { source: local.source } : {}),
    // 单分片：不管要的是哪一段，给出的都是整个文件。
    open: () => ({ size, slice: () => file })
  }
}
