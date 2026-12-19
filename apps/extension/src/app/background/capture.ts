import type { ImageRead } from '~/lib/capture/image'
import type { PendingCapture } from '~/lib/capture/queue'
import type { CaptureNotice, ImageClick, UploadOutcome } from '~/lib/capture/save-image'
import type { ToastTone } from '~/lib/capture/toast'

import { browser } from 'wxt/browser'

import { contentRequests, uploadAsset } from '@libs/api-client'
import { INGEST_URL_MAX_LENGTH } from '@libs/asset-contract'
import { logger } from '@libs/common'

import { apiClient } from '~/lib/api'
import { clearAuthToken, getAuthToken } from '~/lib/auth/token'
import { MAX_IMAGE_BYTES, readImageInPage } from '~/lib/capture/image'
import { productText } from '~/lib/capture/messages'
import { createIndexedDbQueue } from '~/lib/capture/queue'
import { createCapture } from '~/lib/capture/save-image'
import { showToastInPage } from '~/lib/capture/toast'
import { uploadOutcomeOf } from '~/lib/capture/upload-outcome'
import { currentOrganizationId } from '~/lib/capture/workspace'
import { getStorage, StorageKey } from '~/lib/storage'

import { beginSignIn } from './sign-in'

const MENU_ID = 'postfly-save-image'

const TONES: Readonly<Record<CaptureNotice, ToastTone>> = {
  saving: 'progress',
  saved: 'success',
  fetching: 'success',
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

async function upload(capture: PendingCapture): Promise<UploadOutcome> {
  try {
    const organizationId = await currentOrganizationId()
    const source = {
      ...(capture.sourceUrl ? { sourceUrl: capture.sourceUrl } : {}),
      ...(capture.sourceTitle ? { sourceTitle: capture.sourceTitle } : {})
    }
    if (capture.bytes) {
      await uploadAsset(apiClient, {
        organizationId,
        source: capture.bytes,
        request: { filename: capture.filename, mime: capture.mime, source: 'extension', ...source }
      })
    } else if (capture.imageUrl) {
      // The capture's id names the download, so sending a waiting capture again starts nothing new.
      await contentRequests.ingestImage(apiClient, {
        organizationId,
        id: capture.id,
        url: capture.imageUrl,
        ...source,
        // A page address past the limit is left out rather than costing the capture.
        ...(capture.sourceUrl && capture.sourceUrl.length > INGEST_URL_MAX_LENGTH ? { sourceUrl: undefined } : {})
      })
    } else {
      return 'rejected'
    }
    return 'saved'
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

const capture = createCapture({
  readImage,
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
    })
    .catch(error => logger.error('Could not create the context menu:', error))
}

browser.runtime.onInstalled.addListener(createMenu)
browser.runtime.onStartup.addListener(createMenu)
browser.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || !info.srcUrl || tab?.id === undefined) return
  void capture
    .saveImage({
      tabId: tab.id,
      frameId: info.frameId ?? 0,
      srcUrl: info.srcUrl,
      pageUrl: tab.url ?? info.pageUrl ?? null,
      pageTitle: tab.title ?? null
    })
    .catch(error => logger.error('Saving the image failed:', error))
})
// Captures made while signed out go as soon as the session appears; the rest when the worker starts.
getStorage(StorageKey.AUTH_TOKEN).watch(token => {
  if (token) flush()
})
flush()
