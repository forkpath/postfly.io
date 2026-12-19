/** The largest image the extension reads from a page; larger ones are refused with a clear message. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024

/** What reading an image inside the page gives back. It crosses the extension boundary as JSON. */
export type ImageRead =
  | { readonly ok: true; readonly base64: string; readonly mime: string }
  | { readonly ok: false; readonly reason: 'tooLarge' | 'unreadable' }

/**
 * Reads an image's original bytes. It runs inside the page (injected with `scripting.executeScript`),
 * so it sees what the person sees: their sign-in on that site, `blob:` and `data:` images. It must
 * stay self-contained, because only its source text is sent to the page.
 *
 * A same-origin image is asked for with the page's cookies. An image from another origin is asked
 * for without them: with them, the browser refuses every answer that allows any origin (`*`).
 */
export async function readImageInPage(src: string, maxBytes: number): Promise<ImageRead> {
  try {
    const url = new URL(src, location.href)
    const sameOrigin = url.origin === location.origin || url.protocol === 'blob:' || url.protocol === 'data:'
    const response = await fetch(url.href, { credentials: sameOrigin ? 'include' : 'omit' })
    if (!response.ok) return { ok: false, reason: 'unreadable' }
    const blob = await response.blob()
    if (!blob.type.startsWith('image/') || blob.size === 0) return { ok: false, reason: 'unreadable' }
    if (blob.size > maxBytes) return { ok: false, reason: 'tooLarge' }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error ?? new Error('read failed'))
      reader.readAsDataURL(blob)
    })
    return { ok: true, base64: dataUrl.slice(dataUrl.indexOf(',') + 1), mime: blob.type }
  } catch {
    return { ok: false, reason: 'unreadable' }
  }
}

export function base64ToBlob(base64: string, mime: string): Blob {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return new Blob([bytes], { type: mime })
}

const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/heic': 'heic',
  'image/tiff': 'tiff'
}

const FILENAME_MAX_LENGTH = 120
// eslint-disable-next-line no-control-regex
const UNSAFE_IN_NAME = /[\u0000-\u001f\u007f\\/]/g

/**
 * A file name for a saved image: the last path segment of its address when that reads like a name,
 * with the extension that matches what was actually downloaded; otherwise `image-<time>.<ext>`.
 */
export function imageFilename(srcUrl: string, mime: string, now: number): string {
  const type = mime.split(';')[0]?.trim().toLowerCase() ?? ''
  const extension = EXTENSIONS[type] ?? 'img'
  const fallback = `image-${now}.${extension}`
  let segment: string
  try {
    const url = new URL(srcUrl)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return fallback
    segment = decodeURIComponent(url.pathname.split('/').pop() ?? '')
  } catch {
    return fallback
  }
  const stem = segment
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(UNSAFE_IN_NAME, '')
    .trim()
  if (!stem) return fallback
  return `${stem.slice(0, FILENAME_MAX_LENGTH)}.${extension}`
}
