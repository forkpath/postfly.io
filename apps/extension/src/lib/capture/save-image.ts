import type { ClipRead } from './clip'
import type { ImageRead } from './image'
import type { CaptureQueue, PendingCapture } from './queue'
import type { WebClipMode } from '@libs/asset-contract'

import { INGEST_URL_MAX_LENGTH, WEB_CLIP_MIME } from '@libs/asset-contract'

import { clipFilename } from './clip'
import { base64ToBlob, imageFilename } from './image'
import { QUEUE_MAX_AGE_MS, QUEUE_MAX_ITEMS } from './queue'

/** What the person is told after choosing "Save image". */
export type CaptureNotice =
  | 'saving'
  | 'saved'
  /** The page could not read the image; the server downloads it and it appears in the library shortly. */
  | 'fetching'
  /** The page or selection was uploaded; the server makes a document of it shortly. */
  | 'clipped'
  | 'clipUnreadable'
  | 'clipTooLarge'
  /** The server was asked to download the page's video; it appears in the library when that is done. */
  | 'videoQueued'
  /** The server refused: the site was switched off since the banner was shown, or the page is not a video page. */
  | 'videoFailed'
  /** Kept on this browser; it is saved once the person has signed in. */
  | 'signIn'
  /** Kept on this browser; it is saved when the server can be reached again. */
  | 'retryLater'
  | 'queueFull'
  | 'unreadable'
  | 'tooLarge'
  | 'failed'

/**
 * How an upload ended. `signedOut` and `unreachable` can succeed later, so the capture waits in
 * the queue; `rejected` cannot (the server refused this file), so it is not tried again.
 */
export type UploadOutcome = 'saved' | 'signedOut' | 'unreachable' | 'rejected'

export interface ImageClick {
  /** The tab the image is in; notices are shown there. */
  readonly tabId: number
  readonly frameId: number
  readonly srcUrl: string
  readonly pageUrl: string | null
  readonly pageTitle: string | null
}

/** A choice of "Save page" or "Save selection" in the context menu. */
export interface ClipClick {
  readonly tabId: number
  readonly frameId: number
  readonly mode: WebClipMode
  readonly pageUrl: string | null
  readonly pageTitle: string | null
}

/** A choice of "Save" on the banner of a video page. */
export interface VideoClick {
  readonly tabId: number
  readonly pageUrl: string | null
  readonly pageTitle: string | null
}

export interface CaptureDeps {
  readonly readImage: (click: ImageClick) => Promise<ImageRead>
  readonly readClip: (click: ClipClick) => Promise<ClipRead>
  readonly signedIn: () => Promise<boolean>
  /** Sends the file, or asks the server to download `imageUrl` when there is none. Never throws. */
  readonly upload: (capture: PendingCapture) => Promise<UploadOutcome>
  readonly queue: CaptureQueue
  /** Opens the web approval page, unless a sign-in is already waiting there. */
  readonly startSignIn: () => Promise<void>
  /** `tabId` null: there is no page to show it on (captures saved after signing in). */
  readonly notify: (tabId: number | null, notice: CaptureNotice) => Promise<void>
  /** How many captures wait, for the toolbar badge. */
  readonly showWaiting: (count: number) => Promise<void>
  readonly newId: () => string
  readonly now: () => number
}

export interface Capture {
  /** Saves the image the person right-clicked. Resolves with what they were told. */
  saveImage(click: ImageClick): Promise<CaptureNotice>
  /** Saves the page, or what is selected in it, to become a document. Resolves with what they were told. */
  saveClip(click: ClipClick): Promise<CaptureNotice>
  /** Asks the server to download the video of the page the banner was on. Resolves with what they were told. */
  saveVideo(click: VideoClick): Promise<CaptureNotice>
  /** Uploads waiting captures, oldest first. Safe to call at any time; runs one at a time. */
  flush(): Promise<void>
}

const webAddress = (url: string | null): string | null => (url && /^https?:\/\//i.test(url) ? url : null)
/** An address the server accepts for a download; longer ones are refused there. */
const fetchableAddress = (url: string): string | null => {
  const address = webAddress(url)
  return address && address.length <= INGEST_URL_MAX_LENGTH ? address : null
}

export function createCapture(deps: CaptureDeps): Capture {
  let flushing: Promise<void> | null = null

  /** Waiting captures that are still worth keeping; the ones that waited too long are dropped. */
  async function waiting(): Promise<PendingCapture[]> {
    const kept: PendingCapture[] = []
    for (const capture of await deps.queue.list()) {
      if (deps.now() - capture.createdAt > QUEUE_MAX_AGE_MS) await deps.queue.remove(capture.id)
      else kept.push(capture)
    }
    return kept
  }

  async function enqueue(capture: PendingCapture): Promise<boolean> {
    const kept = await waiting()
    if (kept.length >= QUEUE_MAX_ITEMS) return false
    await deps.queue.add(capture)
    await deps.showWaiting(kept.length + 1)
    return true
  }

  async function flushOnce(): Promise<void> {
    if (!(await deps.signedIn())) return
    let saved = 0
    for (const capture of await waiting()) {
      const outcome = await deps.upload(capture)
      // Signed out again, or the server is away: keep this one and everything after it.
      if (outcome === 'signedOut' || outcome === 'unreachable') break
      await deps.queue.remove(capture.id)
      if (outcome === 'saved') saved++
    }
    await deps.showWaiting((await waiting()).length)
    if (saved > 0) await deps.notify(null, 'saved')
  }

  function flush(): Promise<void> {
    flushing ??= flushOnce().finally(() => {
      flushing = null
    })
    return flushing
  }

  async function saveImage(click: ImageClick): Promise<CaptureNotice> {
    const tell = async (notice: CaptureNotice) => {
      await deps.notify(click.tabId, notice)
      return notice
    }
    await deps.notify(click.tabId, 'saving')

    const read = await deps.readImage(click)
    if (!read.ok && read.reason === 'tooLarge') return tell('tooLarge')
    // Many sites keep their images on a host that forbids cross-site reads. The image is public
    // all the same, so the server is asked to download it. Only a web address can be handed over.
    const imageUrl = read.ok ? null : fetchableAddress(click.srcUrl)
    if (!read.ok && !imageUrl) return tell('unreadable')
    const createdAt = deps.now()
    const capture: PendingCapture = {
      id: deps.newId(),
      filename: read.ok ? imageFilename(click.srcUrl, read.mime, createdAt) : '',
      mime: read.ok ? read.mime : '',
      bytes: read.ok ? base64ToBlob(read.base64, read.mime) : null,
      imageUrl,
      sourceUrl: webAddress(click.pageUrl),
      sourceTitle: click.pageTitle?.trim() || null,
      createdAt
    }

    return tell(await submit(capture, capture.bytes ? 'saved' : 'fetching'))
  }

  async function saveClip(click: ClipClick): Promise<CaptureNotice> {
    const tell = async (notice: CaptureNotice) => {
      await deps.notify(click.tabId, notice)
      return notice
    }
    await deps.notify(click.tabId, 'saving')

    const read = await deps.readClip(click)
    if (!read.ok) return tell(read.reason === 'tooLarge' ? 'clipTooLarge' : 'clipUnreadable')
    const createdAt = deps.now()
    return tell(
      await submit(
        {
          id: deps.newId(),
          filename: clipFilename(click.pageTitle, click.pageUrl, createdAt),
          mime: WEB_CLIP_MIME,
          bytes: new Blob([read.html], { type: WEB_CLIP_MIME }),
          imageUrl: null,
          sourceUrl: webAddress(click.pageUrl),
          sourceTitle: click.pageTitle?.trim() || null,
          createdAt
        },
        'clipped'
      )
    )
  }

  async function saveVideo(click: VideoClick): Promise<CaptureNotice> {
    const tell = async (notice: CaptureNotice) => {
      await deps.notify(click.tabId, notice)
      return notice
    }
    // Nothing is read from the page: the server downloads the video from the page's address.
    const videoUrl = click.pageUrl ? fetchableAddress(click.pageUrl) : null
    if (!videoUrl) return tell('videoFailed')
    const notice = await submit(
      {
        id: deps.newId(),
        filename: '',
        mime: '',
        bytes: null,
        imageUrl: null,
        videoUrl,
        sourceUrl: videoUrl,
        sourceTitle: click.pageTitle?.trim() || null,
        createdAt: deps.now()
      },
      'videoQueued'
    )
    return tell(notice === 'failed' ? 'videoFailed' : notice)
  }

  /** Sends a capture now, or keeps it for later when the person is signed out or the server is away. */
  async function submit(capture: PendingCapture, done: CaptureNotice): Promise<CaptureNotice> {
    const outcome = (await deps.signedIn()) ? await deps.upload(capture) : 'signedOut'
    if (outcome === 'saved') {
      // The server answers again: anything that waited for it can go now.
      void flush()
      return done
    }
    if (outcome === 'rejected') return 'failed'

    const kept = await enqueue(capture)
    if (outcome === 'signedOut') await deps.startSignIn()
    if (!kept) return 'queueFull'
    return outcome === 'signedOut' ? 'signIn' : 'retryLater'
  }

  return { saveImage, saveClip, saveVideo, flush }
}
