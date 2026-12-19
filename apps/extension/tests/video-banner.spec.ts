import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { hideVideoBannerInPage, showVideoBannerInPage, VIDEO_BANNER_ID } from '~/lib/capture/video-banner'

const texts = {
  title: 'Save this video',
  notice: 'Only your own content',
  save: 'Save',
  saving: 'Saving…',
  dismiss: 'Not now'
}
const TYPE = 'video.save'
const host = () => document.getElementById(VIDEO_BANNER_ID)
const part = (selector: string) => host()?.shadowRoot?.querySelector<HTMLElement>(selector) ?? null
const show = (player: string | null = null) => showVideoBannerInPage(texts, player, TYPE, VIDEO_BANNER_ID)

describe('@m1.3 C-1.4 the banner on a video page', () => {
  let sendMessage: ReturnType<typeof vi.fn>

  beforeEach(() => {
    sendMessage = vi.fn(async () => undefined)
    vi.stubGlobal('chrome', { runtime: { sendMessage } })
    history.replaceState(null, '', '/watch?v=1')
  })
  afterEach(() => {
    hideVideoBannerInPage(VIDEO_BANNER_ID)
    document.body.innerHTML = ''
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("offers to save, with the reminder about whose content it is, apart from the page's styles", () => {
    show()
    expect(host()?.shadowRoot).not.toBeNull()
    expect(part('[role="region"]')?.getAttribute('aria-label')).toBe('Save this video')
    expect(part('[data-part="notice"]')?.textContent).toBe('Only your own content')
    expect(part('[data-action="save"]')?.textContent).toBe('Save')
    expect(part('[data-action="dismiss"]')?.textContent).toBe('Not now')
  })

  it('is put up once however many times the browser reports the page', () => {
    show()
    const first = host()
    show()
    show()
    expect(host()).toBe(first)
    expect(document.querySelectorAll(`#${VIDEO_BANNER_ID}`)).toHaveLength(1)
  })

  it('tells the extension when "Save" is chosen, once, and then gets out of the way', async () => {
    show()
    const save = part('[data-action="save"]') as HTMLButtonElement
    save.click()
    expect(save.disabled).toBe(true)
    expect(save.textContent).toBe('Saving…')
    save.click()
    expect(sendMessage).toHaveBeenCalledTimes(1)
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: TYPE, timestamp: expect.any(Number) }))
    await vi.waitFor(() => expect(host()).toBeNull())
    // Reported again for the same page: it does not come back.
    show()
    expect(host()).toBeNull()
  })

  it('goes away when the extension can no longer be reached', () => {
    sendMessage.mockImplementation(() => {
      throw new Error('Extension context invalidated')
    })
    show()
    part('[data-action="save"]')?.click()
    expect(host()).toBeNull()
  })

  it('stays away on this page once dismissed, and is offered again on the next video', () => {
    show()
    part('[data-action="dismiss"]')?.click()
    expect(host()).toBeNull()
    show()
    expect(host()).toBeNull()
    expect(sendMessage).not.toHaveBeenCalled()

    history.replaceState(null, '', '/watch?v=2')
    show()
    expect(host()).not.toBeNull()
  })

  it('waits for the player, and shows nothing on a page that never gets one', () => {
    vi.useFakeTimers()
    show('video.player')
    expect(host()).toBeNull()
    vi.advanceTimersByTime(1_000)
    expect(host()).toBeNull()
    document.body.innerHTML = '<video class="player"></video>'
    vi.advanceTimersByTime(500)
    expect(host()).not.toBeNull()

    hideVideoBannerInPage(VIDEO_BANNER_ID)
    document.body.innerHTML = ''
    history.replaceState(null, '', '/watch?v=3')
    show('video.player')
    vi.advanceTimersByTime(60_000)
    expect(host()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops waiting when the page moves on, and treats an unreadable selector as no player', () => {
    vi.useFakeTimers()
    show('video.player')
    history.replaceState(null, '', '/feed')
    document.body.innerHTML = '<video class="player"></video>'
    vi.advanceTimersByTime(500)
    expect(host()).toBeNull()
    expect(vi.getTimerCount()).toBe(0)

    history.replaceState(null, '', '/watch?v=4')
    show('video[')
    vi.advanceTimersByTime(60_000)
    expect(host()).toBeNull()
  })

  it('is taken away when the page is no longer a video page', () => {
    show()
    hideVideoBannerInPage(VIDEO_BANNER_ID)
    expect(host()).toBeNull()
    // Back on the same video: offered again.
    show()
    expect(host()).not.toBeNull()
  })
})
