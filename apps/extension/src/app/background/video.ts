import { browser } from 'wxt/browser'

import { contentRequests } from '@libs/api-client'
import { logger } from '@libs/common'

import { apiClient } from '~/lib/api'
import { productText } from '~/lib/capture/messages'
import { hideVideoBannerInPage, showVideoBannerInPage, VIDEO_BANNER_ID } from '~/lib/capture/video-banner'
import { createVideoSites } from '~/lib/capture/video-sites'
import { createVideoWatch } from '~/lib/capture/video-watch'
import { Message, onMessage } from '~/lib/messaging'
import { getStorage, StorageKey } from '~/lib/storage'

import { capture } from './capture'

const stored = getStorage(StorageKey.VIDEO_SITES)
const sites = createVideoSites({
  read: () => stored.getValue(),
  write: cache => stored.setValue(cache),
  fetch: () => contentRequests.listVideoSites(apiClient),
  now: () => Date.now()
})

const watch = createVideoWatch({
  sites: () => sites.list(),
  show: async (tabId, rule) => {
    const text = (key: string) => productText(`extension.video.banner.${key}`)
    const texts = {
      title: await text('title'),
      notice: await text('notice'),
      save: await text('save'),
      saving: await text('saving'),
      dismiss: await text('dismiss')
    }
    await browser.scripting.executeScript({
      target: { tabId },
      func: showVideoBannerInPage,
      args: [texts, rule.player, Message.VIDEO_SAVE, VIDEO_BANNER_ID]
    })
  },
  hide: async tabId => {
    await browser.scripting.executeScript({ target: { tabId }, func: hideVideoBannerInPage, args: [VIDEO_BANNER_ID] })
  }
})

const look = (tabId: number, address: string | undefined) =>
  void watch.look(tabId, address).catch(error => logger.warn('Could not check the page for a video:', error))

// The address is only present for tabs on sites the person allowed, so other tabs cost nothing.
browser.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url !== undefined || change.status === 'complete') look(tabId, tab.url)
})
// A site was just allowed in the popup: its open pages get the banner without a reload.
browser.permissions.onAdded.addListener(() => {
  void browser.tabs
    .query({})
    .then(tabs => {
      for (const tab of tabs) if (tab.id !== undefined) look(tab.id, tab.url)
    })
    .catch(error => logger.warn('Could not look at the open tabs:', error))
})

// "Save" on the banner. The message comes from the page the banner is on; its tab says which.
onMessage(Message.VIDEO_SAVE, ({ sender }) => {
  const tab = sender.tab
  if (tab?.id === undefined) return
  void capture
    .saveVideo({ tabId: tab.id, pageUrl: tab.url ?? sender.url ?? null, pageTitle: tab.title ?? null })
    .catch(error => logger.error('Saving the video failed:', error))
})
