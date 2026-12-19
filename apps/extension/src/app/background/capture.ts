import type { ClipRead } from '~/lib/capture/clip'
import type { ImageRead } from '~/lib/capture/image'
import type { PendingCapture } from '~/lib/capture/queue'
import type { CaptureNotice, ClipClick, ImageClick, UploadOutcome } from '~/lib/capture/save-image'
import type { Filing } from '~/lib/capture/target'
import type { ToastTone } from '~/lib/capture/toast'

import { browser } from 'wxt/browser'

import { contentRequests, uploadAsset } from '@libs/api-client'
import { INGEST_URL_MAX_LENGTH, WEB_CLIP_MAX_BYTES, WEB_CLIP_META_NAME } from '@libs/asset-contract'
import { logger } from '@libs/common'

import { apiClient } from '~/lib/api'
import { clearAuthToken, getAuthToken } from '~/lib/auth/token'
import { readClipInPage } from '~/lib/capture/clip'
import { MAX_IMAGE_BYTES, readImageInPage } from '~/lib/capture/image'
import { productText } from '~/lib/capture/messages'
import { createIndexedDbQueue } from '~/lib/capture/queue'
import { createCapture } from '~/lib/capture/save-image'
import { filingOf, filingRequest, isFiled, isUnknownFiling } from '~/lib/capture/target'
import { showToastInPage } from '~/lib/capture/toast'
import { uploadOutcomeOf } from '~/lib/capture/upload-outcome'
import { currentOrganizationId } from '~/lib/capture/workspace'
import { getStorage, StorageKey } from '~/lib/storage'

import { beginSignIn } from './sign-in'

const MENU_ID = 'postfly-save-image'
const PAGE_MENU_ID = 'postfly-save-page'
const SELECTION_MENU_ID = 'postfly-save-selection'

const TONES: Readonly<Record<CaptureNotice, ToastTone>> = {
  saving: 'progress',
  saved: 'success',
  fetching: 'success',
  clipped: 'success',
  clipUnreadable: 'problem',
  clipTooLarge: 'problem',
  videoQueued: 'success',
  videoFailed: 'problem',
  signIn: 'progress',
  retryLater: 'progress',
  queueFull: 'problem',
  unreadable: 'problem',
  tooLarge: 'problem',
  failed: 'problem'
}
/** "Saving…" stays until the result replaces it; the cap only covers a worker that was stopped midway. */
const lifeOf = (notice: CaptureNotice) => (notice === 'saving' ? 60_000 : notice === 'saved' ? 3_000 : 7_000)

async function readIn(tabId: number, frameId: number, srcUrl: string): Promise<ImageRead> {
  const [injection] = await browser.scripting.executeScript({
    target: { tabId, frameIds: [frameId] },
    func: readImageInPage,
    args: [srcUrl, MAX_IMAGE_BYTES]
  })
  return (injection?.result as ImageRead | undefined) ?? { ok: false, reason: 'unreadable' }
}

/**
 * Reads the image where it is shown. The click grants access to the tab's own page; a frame from
 * another site may be out of reach, and then the top page asks for the image instead.
 */
async function readImage({ tabId, frameId, srcUrl }: ImageClick): Promise<ImageRead> {
  for (const frame of frameId === 0 ? [0] : [frameId, 0]) {
    try {
      const read = await readIn(tabId, frame, srcUrl)
      if (read.ok || read.reason === 'tooLarge') return read
    } catch (error) {
      logger.warn('Could not read the image in frame', frame, error)
    }
  }
  return { ok: false, reason: 'unreadable' }
}

/** Snapshots the page or the selection in the frame that was clicked; the whole page is always the top frame. */
async function readClip({ tabId, frameId, mode }: ClipClick): Promise<ClipRead> {
  try {
    const [injection] = await browser.scripting.executeScript({
      target: { tabId, frameIds: [mode === 'selection' ? frameId : 0] },
      func: readClipInPage,
      args: [mode, WEB_CLIP_MAX_BYTES, WEB_CLIP_META_NAME]
    })
    return (injection?.result as ClipRead | undefined) ?? { ok: false, reason: 'unreadable' }
  } catch (error) {
    logger.warn('Could not read the page:', error)
    return { ok: false, reason: 'unreadable' }
  }
}

/** Sends one capture, filed as given. */
async function send(capture: PendingCapture, organizationId: string, filing: Filing): Promise<boolean> {
  const details = {
    ...(capture.sourceUrl ? { sourceUrl: capture.sourceUrl } : {}),
    ...(capture.sourceTitle ? { sourceTitle: capture.sourceTitle } : {}),
    ...filingRequest(filing)
  }
  if (capture.bytes) {
    await uploadAsset(apiClient, {
      organizationId,
      source: capture.bytes,
      request: { filename: capture.filename, mime: capture.mime, source: 'extension', ...details }
    })
    return true
  }
  if (capture.videoUrl) {
    // As with an image the server fetches: the capture's id names the download.
    await contentRequests.ingestVideo(apiClient, {
      organizationId,
      id: capture.id,
      url: capture.videoUrl,
      ...(capture.sourceTitle ? { sourceTitle: capture.sourceTitle } : {}),
      ...filingRequest(filing)
    })
    return true
  }
  if (capture.imageUrl) {
    // The capture's id names the download, so sending a waiting capture again starts nothing new.
    await contentRequests.ingestImage(apiClient, {
      organizationId,
      id: capture.id,
      url: capture.imageUrl,
      ...details,
      // A page address past the limit is left out rather than costing the capture.
      ...(capture.sourceUrl && capture.sourceUrl.length > INGEST_URL_MAX_LENGTH ? { sourceUrl: undefined } : {})
    })
    return true
  }
  return false
}

/**
 * Captures go where the popup last said: the project and tags are read when the capture is sent,
 * so one that waited for a sign-in is filed by the choice made after it.
 */
async function upload(capture: PendingCapture): Promise<UploadOutcome> {
  try {
    const organizationId = await currentOrganizationId()
    const target = getStorage(StorageKey.CAPTURE_TARGET)
    const filing = filingOf(await target.getValue(), organizationId)
    try {
      return (await send(capture, organizationId, filing)) ? 'saved' : 'rejected'
    } catch (error) {
      if (!isFiled(filing) || !isUnknownFiling(error)) throw error
      // The project or a tag was deleted on the web: forget the choice and save the capture unfiled.
      await target.removeValue()
      return (await send(capture, organizationId, { projectId: null, tagIds: [] })) ? 'saved' : 'rejected'
    }
  } catch (error) {
    const outcome = uploadOutcomeOf(error)
    // The server no longer accepts the session: forget it, so the popup and the next save agree.
    if (outcome === 'signedOut') await clearAuthToken()
    else logger.error('Saving a capture failed:', error)
    return outcome
  }
}

async function showWaiting(count: number): Promise<void> {
  await browser.action.setBadgeBackgroundColor({ color: '#52525b' })
  await browser.action.setBadgeText({ text: count > 0 ? String(count) : '' })
}

async function notify(tabId: number | null, notice: CaptureNotice): Promise<void> {
  if (tabId === null) return
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      func: showToastInPage,
      args: [await productText(`extension.capture.${notice}`), TONES[notice], lifeOf(notice)]
    })
  } catch (error) {
    // The tab was closed or moved to a page the extension may not touch; the badge still tells.
    logger.warn('Could not show the capture notice:', error)
  }
}

export const capture = createCapture({
  readImage,
  readClip,
  signedIn: async () => (await getAuthToken()) !== null,
  upload,
  queue: createIndexedDbQueue(),
  startSignIn: beginSignIn,
  notify,
  showWaiting,
  newId: () => crypto.randomUUID(),
  now: () => Date.now()
})

const flush = () => void capture.flush().catch(error => logger.error('Sending waiting captures failed:', error))

let menu: Promise<void> = Promise.resolve()
/** The menu outlives the worker; it is rebuilt on install, update and browser start to follow the language. */
function createMenu(): void {
  menu = menu
    .then(async () => {
      await browser.contextMenus.removeAll()
      browser.contextMenus.create({
        id: MENU_ID,
        title: await productText('extension.capture.menu'),
        contexts: ['image']
      })
      browser.contextMenus.create({
        id: SELECTION_MENU_ID,
        title: await productText('extension.capture.menuSelection'),
        contexts: ['selection']
      })
      browser.contextMenus.create({
        id: PAGE_MENU_ID,
        title: await productText('extension.capture.menuPage'),
        contexts: ['page']
      })
    })
    .catch(error => logger.error('Could not create the context menu:', error))
}

browser.runtime.onInstalled.addListener(createMenu)
browser.runtime.onStartup.addListener(createMenu)
browser.contextMenus.onClicked.addListener((info, tab) => {
  if (tab?.id === undefined) return
  const page = {
    tabId: tab.id,
    frameId: info.frameId ?? 0,
    pageUrl: tab.url ?? info.pageUrl ?? null,
    pageTitle: tab.title ?? null
  }
  if (info.menuItemId === MENU_ID && info.srcUrl) {
    void capture
      .saveImage({ ...page, srcUrl: info.srcUrl })
      .catch(error => logger.error('Saving the image failed:', error))
  } else if (info.menuItemId === PAGE_MENU_ID || info.menuItemId === SELECTION_MENU_ID) {
    void capture
      .saveClip({ ...page, mode: info.menuItemId === PAGE_MENU_ID ? 'page' : 'selection' })
      .catch(error => logger.error('Saving the page failed:', error))
  }
})
// Captures made while signed out go as soon as the session appears; the rest when the worker starts.
getStorage(StorageKey.AUTH_TOKEN).watch(token => {
  if (token) flush()
})
flush()
