// @vitest-environment node
// Node has the real Blob (jsdom's cannot be read back), and nothing here touches the DOM.
import type { ClipRead } from '~/lib/capture/clip'
import type { ImageRead } from '~/lib/capture/image'
import type { CaptureQueue, PendingCapture } from '~/lib/capture/queue'
import type { CaptureDeps, CaptureNotice, ClipClick, ImageClick, UploadOutcome } from '~/lib/capture/save-image'

import { describe, expect, it } from 'vitest'

import { UploadPartError } from '@libs/api-client'

import { clipFilename } from '~/lib/capture/clip'
import { base64ToBlob, imageFilename } from '~/lib/capture/image'
import { QUEUE_MAX_AGE_MS, QUEUE_MAX_ITEMS } from '~/lib/capture/queue'
import { createCapture } from '~/lib/capture/save-image'
import { SignedOutError, uploadOutcomeOf } from '~/lib/capture/upload-outcome'

const PNG = { ok: true, base64: btoa('png-bytes'), mime: 'image/png' } as const satisfies ImageRead

const click = (overrides: Partial<ImageClick> = {}): ImageClick => ({
  tabId: 7,
  frameId: 0,
  srcUrl: 'https://cdn.example.test/photos/sunset.jpeg?w=800',
  pageUrl: 'https://blog.example.test/post',
  pageTitle: '  A day at the beach ',
  ...overrides
})

function memoryQueue(initial: PendingCapture[] = []): CaptureQueue & { readonly items: PendingCapture[] } {
  const items = [...initial]
  return {
    items,
    add: async capture => void items.push(capture),
    list: async () => [...items].sort((a, b) => a.createdAt - b.createdAt),
    remove: async id => void items.splice(0, items.length, ...items.filter(item => item.id !== id))
  }
}

const waitingCapture = (id: string, createdAt: number): PendingCapture => ({
  id,
  filename: `${id}.png`,
  mime: 'image/png',
  bytes: new Blob(['x'], { type: 'image/png' }),
  imageUrl: null,
  sourceUrl: 'https://blog.example.test/post',
  sourceTitle: 'Post',
  createdAt
})

function harness(options: {
  read?: ImageRead
  clip?: ClipRead
  signedIn?: boolean
  outcomes?: UploadOutcome[]
  queued?: PendingCapture[]
}) {
  const state = {
    signedIn: options.signedIn ?? true,
    outcomes: [...(options.outcomes ?? [])],
    uploads: [] as PendingCapture[],
    notices: [] as Array<[number | null, CaptureNotice]>,
    signIns: 0,
    badge: [] as number[],
    clock: 1_800_000_000_000,
    ids: 0
  }
  const queue = memoryQueue(options.queued)
  const deps: CaptureDeps = {
    readImage: async () => options.read ?? PNG,
    readClip: async () => options.clip ?? { ok: true, html: '<html><body><p>Clipped</p></body></html>' },
    signedIn: async () => state.signedIn,
    upload: async capture => {
      state.uploads.push(capture)
      return state.outcomes.shift() ?? 'saved'
    },
    queue,
    startSignIn: async () => void state.signIns++,
    notify: async (tabId, notice) => void state.notices.push([tabId, notice]),
    showWaiting: async count => void state.badge.push(count),
    newId: () => `capture-${++state.ids}`,
    now: () => state.clock
  }
  return { state, queue, capture: createCapture(deps) }
}

describe('@m1.3 C-1.1 saving an image from the context menu', () => {
  it('uploads the original bytes with the page as its source and says so on the page', async () => {
    const { state, queue, capture } = harness({})

    await expect(capture.saveImage(click())).resolves.toBe('saved')

    expect(state.uploads).toHaveLength(1)
    const [saved] = state.uploads
    expect(saved).toMatchObject({
      filename: 'sunset.png',
      mime: 'image/png',
      sourceUrl: 'https://blog.example.test/post',
      sourceTitle: 'A day at the beach'
    })
    expect(saved?.imageUrl).toBeNull()
    await expect(saved?.bytes?.text()).resolves.toBe('png-bytes')
    expect(state.notices).toEqual([
      [7, 'saving'],
      [7, 'saved']
    ])
    expect(queue.items).toEqual([])
    expect(state.signIns).toBe(0)
  })

  it('leaves out a source address the library could not link to', async () => {
    const { state, capture } = harness({})
    await capture.saveImage(click({ pageUrl: 'file:///Users/me/page.html', pageTitle: '   ' }))
    expect(state.uploads[0]).toMatchObject({ sourceUrl: null, sourceTitle: null })
  })

  it('says the image is too large and uploads nothing', async () => {
    const { state, queue, capture } = harness({ read: { ok: false, reason: 'tooLarge' } })
    await expect(capture.saveImage(click())).resolves.toBe('tooLarge')
    expect(state.uploads).toEqual([])
    expect(queue.items).toEqual([])
    expect(state.notices.at(-1)).toEqual([7, 'tooLarge'])
  })

  it('asks the server to download a web image the page could not read', async () => {
    const { state, queue, capture } = harness({ read: { ok: false, reason: 'unreadable' } })

    await expect(capture.saveImage(click())).resolves.toBe('fetching')

    expect(state.uploads).toEqual([
      {
        id: 'capture-1',
        filename: '',
        mime: '',
        bytes: null,
        imageUrl: 'https://cdn.example.test/photos/sunset.jpeg?w=800',
        sourceUrl: 'https://blog.example.test/post',
        sourceTitle: 'A day at the beach',
        createdAt: state.clock
      }
    ])
    expect(state.notices).toEqual([
      [7, 'saving'],
      [7, 'fetching']
    ])
    expect(queue.items).toEqual([])
  })

  it.each([
    'blob:https://blog.example.test/3f6c',
    'data:image/png;base64,AAAA',
    'file:///Users/me/a.png',
    `https://cdn.example.test/${'a'.repeat(2100)}.png`
  ])('says the image is unreadable when the server could not be asked for %s', async srcUrl => {
    const { state, queue, capture } = harness({ read: { ok: false, reason: 'unreadable' } })
    await expect(capture.saveImage(click({ srcUrl }))).resolves.toBe('unreadable')
    expect(state.uploads).toEqual([])
    expect(queue.items).toEqual([])
    expect(state.notices.at(-1)).toEqual([7, 'unreadable'])
  })

  it('keeps a download request while signed out or offline and sends it under the same id later', async () => {
    const { state, queue, capture } = harness({ read: { ok: false, reason: 'unreadable' }, signedIn: false })
    await expect(capture.saveImage(click())).resolves.toBe('signIn')
    expect(queue.items).toMatchObject([{ id: 'capture-1', bytes: null, imageUrl: click().srcUrl }])
    expect(state.uploads).toEqual([])

    state.signedIn = true
    state.outcomes.push('unreachable')
    await capture.flush()
    expect(queue.items).toHaveLength(1)

    await capture.flush()
    expect(queue.items).toEqual([])
    // Both attempts carried the same id, which is what makes the server start one download.
    expect(state.uploads.map(sent => sent.id)).toEqual(['capture-1', 'capture-1'])
  })

  it('tells the person when the server refuses the download request', async () => {
    const { queue, capture } = harness({ read: { ok: false, reason: 'unreadable' }, outcomes: ['rejected'] })
    await expect(capture.saveImage(click())).resolves.toBe('failed')
    expect(queue.items).toEqual([])
  })

  it('does not keep an image the server refused for good', async () => {
    const { state, queue, capture } = harness({ outcomes: ['rejected'] })
    await expect(capture.saveImage(click())).resolves.toBe('failed')
    expect(queue.items).toEqual([])
    expect(state.signIns).toBe(0)
  })

  it('keeps the image and tries again later when the server cannot be reached', async () => {
    const { state, queue, capture } = harness({ outcomes: ['unreachable'] })
    await expect(capture.saveImage(click())).resolves.toBe('retryLater')
    expect(queue.items.map(item => item.id)).toEqual(['capture-1'])
    expect(state.badge).toEqual([1])
    expect(state.signIns).toBe(0)

    await capture.flush()
    expect(queue.items).toEqual([])
    expect(state.badge.at(-1)).toBe(0)
  })
})

describe('@m1.3 C-1.6 captures made while signed out', () => {
  it('keeps the image, leads to sign-in, and saves it once the session exists', async () => {
    const { state, queue, capture } = harness({ signedIn: false })

    await expect(capture.saveImage(click())).resolves.toBe('signIn')
    expect(state.uploads).toEqual([])
    expect(state.signIns).toBe(1)
    expect(queue.items).toHaveLength(1)
    expect(state.badge).toEqual([1])

    // Still signed out: nothing is sent.
    await capture.flush()
    expect(state.uploads).toEqual([])

    state.signedIn = true
    await capture.flush()
    expect(state.uploads.map(item => item.id)).toEqual(['capture-1'])
    expect(state.uploads[0]).toMatchObject({ sourceUrl: 'https://blog.example.test/post' })
    expect(queue.items).toEqual([])
    expect(state.badge.at(-1)).toBe(0)
    expect(state.notices.at(-1)).toEqual([null, 'saved'])
  })

  it('treats a session the server no longer accepts like being signed out', async () => {
    const { state, queue, capture } = harness({ outcomes: ['signedOut'] })
    await expect(capture.saveImage(click())).resolves.toBe('signIn')
    expect(state.signIns).toBe(1)
    expect(queue.items).toHaveLength(1)
  })

  it('refuses a new capture when too many already wait, and still leads to sign-in', async () => {
    const now = 1_800_000_000_000
    const queued = Array.from({ length: QUEUE_MAX_ITEMS }, (_, index) => waitingCapture(`old-${index}`, now - index))
    const { state, queue, capture } = harness({ signedIn: false, queued })
    await expect(capture.saveImage(click())).resolves.toBe('queueFull')
    expect(queue.items).toHaveLength(QUEUE_MAX_ITEMS)
    expect(state.signIns).toBe(1)
  })

  it('sends waiting captures oldest first and stops at the first that cannot go yet', async () => {
    const now = 1_800_000_000_000
    const queued = [waitingCapture('second', now - 10), waitingCapture('first', now - 20), waitingCapture('third', now)]
    const { state, queue, capture } = harness({ queued, outcomes: ['saved', 'unreachable'] })

    await capture.flush()

    expect(state.uploads.map(item => item.id)).toEqual(['first', 'second'])
    expect(queue.items.map(item => item.id).sort()).toEqual(['second', 'third'])
    expect(state.badge.at(-1)).toBe(2)
  })

  it('drops a waiting capture the server refuses and one that waited too long', async () => {
    const now = 1_800_000_000_000
    const queued = [waitingCapture('stale', now - QUEUE_MAX_AGE_MS - 1), waitingCapture('refused', now - 5)]
    const { state, queue, capture } = harness({ queued, outcomes: ['rejected'] })

    await capture.flush()

    expect(state.uploads.map(item => item.id)).toEqual(['refused'])
    expect(queue.items).toEqual([])
    expect(state.notices).toEqual([])
  })

  it('uploads each waiting capture once when flushes overlap', async () => {
    const { state, capture } = harness({ queued: [waitingCapture('only', 1_800_000_000_000)] })
    await Promise.all([capture.flush(), capture.flush(), capture.flush()])
    expect(state.uploads.map(item => item.id)).toEqual(['only'])
  })
})

const clipClick = (overrides: Partial<ClipClick> = {}): ClipClick => ({
  tabId: 7,
  frameId: 0,
  mode: 'page',
  pageUrl: 'https://blog.example.test/post',
  pageTitle: '  A day at the beach ',
  ...overrides
})

describe('@m1.3 C-1.3 clipping a page or a selection', () => {
  it('uploads the snapshot as an HTML file with the page as its source', async () => {
    const { state, queue, capture } = harness({})

    await expect(capture.saveClip(clipClick())).resolves.toBe('clipped')

    const [sent] = state.uploads
    expect(sent).toMatchObject({
      id: 'capture-1',
      filename: 'A day at the beach.html',
      mime: 'text/html',
      imageUrl: null,
      sourceUrl: 'https://blog.example.test/post',
      sourceTitle: 'A day at the beach'
    })
    expect(sent?.bytes?.type).toBe('text/html')
    await expect(sent?.bytes?.text()).resolves.toBe('<html><body><p>Clipped</p></body></html>')
    expect(state.notices).toEqual([
      [7, 'saving'],
      [7, 'clipped']
    ])
    expect(queue.items).toEqual([])
  })

  it.each([
    ['unreadable', 'clipUnreadable'],
    ['tooLarge', 'clipTooLarge']
  ] as const)('says so when the page is %s and uploads nothing', async (reason, notice) => {
    const { state, queue, capture } = harness({ clip: { ok: false, reason } })
    await expect(capture.saveClip(clipClick({ mode: 'selection' }))).resolves.toBe(notice)
    expect(state.uploads).toEqual([])
    expect(queue.items).toEqual([])
  })

  it('@m1.3 C-1.6 keeps a clip made while signed out or offline and sends it later', async () => {
    const { state, queue, capture } = harness({ signedIn: false })
    await expect(capture.saveClip(clipClick())).resolves.toBe('signIn')
    expect(state.signIns).toBe(1)
    expect(queue.items).toMatchObject([{ id: 'capture-1', mime: 'text/html' }])

    state.signedIn = true
    state.outcomes.push('unreachable')
    await expect(capture.saveClip(clipClick({ pageTitle: 'Second' }))).resolves.toBe('retryLater')
    expect(queue.items).toHaveLength(2)

    await capture.flush()
    expect(queue.items).toEqual([])
    expect(state.uploads.map(sent => sent.filename)).toEqual(['Second.html', 'A day at the beach.html', 'Second.html'])
  })

  it('does not keep a clip the server refused, and leaves out a source the library could not link to', async () => {
    const refused = harness({ outcomes: ['rejected'] })
    await expect(refused.capture.saveClip(clipClick())).resolves.toBe('failed')
    expect(refused.queue.items).toEqual([])

    const local = harness({})
    await local.capture.saveClip(clipClick({ pageUrl: 'file:///Users/me/page.html', pageTitle: null }))
    expect(local.state.uploads[0]).toMatchObject({ sourceUrl: null, sourceTitle: null })
    expect(local.state.uploads[0]?.filename).toMatch(/^clip-\d+\.html$/)
  })

  it('names the snapshot after the page', () => {
    expect(clipFilename('  Tides: a "guide" / 2026?  ', 'https://example.test/a', 5)).toBe('Tides a guide 2026.html')
    expect(clipFilename('', 'https://blog.example.test/a', 5)).toBe('blog.example.test.html')
    expect(clipFilename(null, 'not a url', 5)).toBe('clip-5.html')
    expect(clipFilename('x'.repeat(300), null, 5)).toHaveLength(125)
  })
})

describe('image file names', () => {
  it.each([
    ['https://cdn.example.test/a/b/sunset.jpeg?w=800', 'image/png', 'sunset.png'],
    ['https://cdn.example.test/%E6%B5%B7%E8%BE%B9.jpg', 'image/jpeg', '海边.jpg'],
    ['https://cdn.example.test/render', 'image/webp; charset=binary', 'render.webp'],
    ['https://cdn.example.test/', 'image/gif', 'image-42.gif'],
    ['data:image/png;base64,AAAA', 'image/png', 'image-42.png'],
    ['blob:https://app.example.test/1b2c', 'image/x-unknown', 'image-42.img'],
    ['https://cdn.example.test/%E0%A4%A', 'image/png', 'image-42.png']
  ])('%s as %s becomes %s', (src, mime, expected) => {
    expect(imageFilename(src, mime, 42)).toBe(expected)
  })

  it('turns the bytes read in the page back into a file of the same type', async () => {
    const blob = base64ToBlob(btoa('\u0000\u00ffabc'), 'image/png')
    expect(blob.type).toBe('image/png')
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([0, 255, 97, 98, 99])
  })
})

describe('reading a failed upload', () => {
  const withStatus = (status: number) => Object.assign(new Error('refused'), { status })

  it.each([
    [withStatus(401), 'signedOut'],
    [new SignedOutError(), 'signedOut'],
    [withStatus(503), 'unreachable'],
    [withStatus(429), 'unreachable'],
    [withStatus(400), 'rejected'],
    [withStatus(413), 'rejected'],
    [new TypeError('Failed to fetch'), 'unreachable'],
    [Object.assign(new Error('bad shape'), { name: 'ZodError' }), 'rejected'],
    [new UploadPartError(1, null, 'upload-1'), 'unreachable'],
    [new UploadPartError(1, 500, 'upload-1'), 'unreachable'],
    [new UploadPartError(1, 403, 'upload-1'), 'rejected']
  ] as const)('%o is %s', (error, expected) => {
    expect(uploadOutcomeOf(error)).toBe(expected)
  })
})

describe('@m1.3 C-1.4 saving the video of a page from the banner', () => {
  const video = { tabId: 7, pageUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', pageTitle: '  A talk - YouTube ' }

  it("asks the server to download it from the page's address, reading nothing from the page", async () => {
    const { state, queue, capture } = harness({})
    await expect(capture.saveVideo(video)).resolves.toBe('videoQueued')
    expect(state.uploads).toEqual([
      {
        id: 'capture-1',
        filename: '',
        mime: '',
        bytes: null,
        imageUrl: null,
        videoUrl: video.pageUrl,
        sourceUrl: video.pageUrl,
        sourceTitle: 'A talk - YouTube',
        createdAt: state.clock
      }
    ])
    expect(state.notices).toEqual([[7, 'videoQueued']])
    expect(queue.items).toEqual([])
  })

  it('keeps it for after the sign-in when signed out, and sends it then', async () => {
    const { state, queue, capture } = harness({ signedIn: false })
    await expect(capture.saveVideo(video)).resolves.toBe('signIn')
    expect(state.signIns).toBe(1)
    expect(queue.items).toHaveLength(1)
    state.signedIn = true
    await capture.flush()
    expect(state.uploads.map(sent => sent.videoUrl)).toEqual([video.pageUrl])
    expect(queue.items).toEqual([])
  })

  it('says the video cannot be saved when the server refuses, such as a site switched off meanwhile', async () => {
    const { state, queue, capture } = harness({ outcomes: ['rejected'] })
    await expect(capture.saveVideo(video)).resolves.toBe('videoFailed')
    expect(state.notices).toEqual([[7, 'videoFailed']])
    expect(queue.items).toEqual([])
  })

  it('sends nothing for a page without a web address', async () => {
    for (const pageUrl of [null, 'chrome://extensions', `https://www.youtube.com/watch?v=${'a'.repeat(2100)}`]) {
      const { state, capture } = harness({})
      await expect(capture.saveVideo({ ...video, pageUrl })).resolves.toBe('videoFailed')
      expect(state.uploads).toEqual([])
    }
  })
})
