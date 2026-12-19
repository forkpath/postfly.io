/** 相册或文件选择器返回的一项里，上传需要用到的字段。 */
export interface PickedAsset {
  uri: string
  fileName?: string | null
  mimeType?: string | null
  type?: string | null
}

const EXTENSION_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  html: 'text/html',
  htm: 'text/html'
}

function extensionOf(value: string): string {
  const path = value.split(/[?#]/)[0] ?? ''
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/**
 * 选中项的文件名与 MIME。Android 的 content:// 地址常常没有文件名，
 * 个别机型也不给 MIME 或只给 application/octet-stream，这里按扩展名和媒体类型补齐；
 * 补不出来时 MIME 为空，由上传队列拒绝。
 */
export function describePickedAsset(asset: PickedAsset): { name: string; mime: string } {
  const extension = extensionOf(asset.fileName ?? '') || extensionOf(asset.uri)
  const reported = asset.mimeType?.trim() ?? ''
  // 文件 App 对 .md 这类文件常报「未知的二进制」，这时扩展名更可信。
  const mime = (reported === 'application/octet-stream' ? '' : reported) || EXTENSION_MIME[extension] || ''

  const fromUri = decodeURIComponent((asset.uri.split(/[?#]/)[0] ?? '').split('/').pop() ?? '')
  const given = asset.fileName?.trim() || (extensionOf(fromUri) ? fromUri : '')
  if (given) return { name: given, mime }

  const kind = mime.startsWith('video/') || asset.type === 'video' ? 'video' : 'photo'
  const suffix = extension || mime.split('/')[1]?.replace('quicktime', 'mov').replace('jpeg', 'jpg') || ''
  return { name: suffix ? `${kind}.${suffix}` : kind, mime }
}
