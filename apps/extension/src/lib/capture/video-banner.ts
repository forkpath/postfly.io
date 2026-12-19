export interface VideoBannerTexts {
  readonly title: string
  /** The reminder that only one's own or licensed content should be saved. */
  readonly notice: string
  readonly save: string
  readonly saving: string
  readonly dismiss: string
}

export const VIDEO_BANNER_ID = 'postfly-video-banner'

/**
 * Offers to save the video of the page, in a corner of the page. It runs inside the page
 * (injected with `scripting.executeScript`), so it must stay self-contained. The banner sits in a
 * shadow root, apart from the page's styles. With a `player` selector it waits until the player is
 * there, so a page of the right address without a video shows nothing. Choosing "Save" sends
 * `message` to the extension; the page itself is not read.
 */
export function showVideoBannerInPage(
  texts: VideoBannerTexts,
  player: string | null,
  messageType: string,
  hostId: string
): void {
  const state = window as unknown as { __postflyVideo?: { address: string; dismissed: boolean; timer?: number } }
  const address = location.href
  const current = state.__postflyVideo
  // Asked again for the same page (the browser reports several updates per load): keep what is there.
  if (current?.address === address && (current.dismissed || document.getElementById(hostId))) return
  if (current?.timer !== undefined) clearInterval(current.timer)
  document.getElementById(hostId)?.remove()
  const mine: { address: string; dismissed: boolean; timer?: number } = { address, dismissed: false }
  state.__postflyVideo = mine

  const present = () => {
    if (player === null) return true
    try {
      return document.querySelector(player) !== null
    } catch {
      // A selector the browser cannot read never matches.
      return false
    }
  }

  const show = () => {
    if (document.getElementById(hostId)) return
    const host = document.createElement('div')
    host.id = hostId
    host.style.cssText = 'all:initial;position:fixed;bottom:16px;right:16px;z-index:2147483646'
    const root = host.attachShadow({ mode: 'open' })

    const box = document.createElement('div')
    box.setAttribute('role', 'region')
    box.setAttribute('aria-label', texts.title)
    box.style.cssText = [
      'display:flex',
      'flex-direction:column',
      'gap:8px',
      'width:300px',
      'padding:12px 14px',
      'border-radius:12px',
      'background:#fff',
      'color:#18181b',
      'border:1px solid #e4e4e7',
      'box-shadow:0 6px 24px rgba(0,0,0,.16)',
      'font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif'
    ].join(';')

    const title = document.createElement('div')
    title.textContent = texts.title
    title.style.cssText = 'font-weight:600'
    const notice = document.createElement('div')
    notice.dataset.part = 'notice'
    notice.textContent = texts.notice
    notice.style.cssText = 'color:#52525b;font-size:12px'

    const actions = document.createElement('div')
    actions.style.cssText = 'display:flex;gap:8px;justify-content:flex-end'
    const button = 'font:inherit;padding:6px 12px;border-radius:8px;cursor:pointer'
    const dismiss = document.createElement('button')
    dismiss.type = 'button'
    dismiss.dataset.action = 'dismiss'
    dismiss.textContent = texts.dismiss
    dismiss.style.cssText = `${button};background:#fff;color:#18181b;border:1px solid #e4e4e7`
    dismiss.addEventListener('click', () => {
      mine.dismissed = true
      host.remove()
    })
    const save = document.createElement('button')
    save.type = 'button'
    save.dataset.action = 'save'
    save.textContent = texts.save
    save.style.cssText = `${button};background:#18181b;color:#fff;border:1px solid #18181b`
    save.addEventListener('click', () => {
      save.disabled = true
      save.textContent = texts.saving
      // The extension's own message format: see `~/lib/messaging`.
      const message = { id: Date.now(), type: messageType, data: undefined, timestamp: Date.now() }
      const done = () => {
        mine.dismissed = true
        host.remove()
      }
      try {
        void Promise.resolve(chrome.runtime.sendMessage(message)).then(done, done)
      } catch {
        // The extension was reloaded under this page: the banner can do nothing more.
        done()
      }
    })
    actions.append(dismiss, save)
    box.append(title, notice, actions)
    root.append(box)
    document.documentElement.append(host)
  }

  if (present()) {
    show()
    return
  }
  // Players are put in after the page loads. Look for a while, then give up quietly.
  let looks = 0
  mine.timer = window.setInterval(() => {
    looks += 1
    const moved = location.href !== address
    if (moved || looks > 40 || present()) {
      clearInterval(mine.timer)
      mine.timer = undefined
      if (!moved && looks <= 40) show()
    }
  }, 500)
}

/** Takes the banner away: the page is no longer a video page (sites change address without reloading). */
export function hideVideoBannerInPage(hostId: string): void {
  const state = window as unknown as { __postflyVideo?: { timer?: number } }
  if (state.__postflyVideo?.timer !== undefined) clearInterval(state.__postflyVideo.timer)
  state.__postflyVideo = undefined
  document.getElementById(hostId)?.remove()
}
