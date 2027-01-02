import type { AssetDetail as AssetDetailData, AssetVersion } from '@libs/asset-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AssetDetail, PREVIEW_POLL_MS, VIEWER_INFO_KEY } from './asset-detail'

const ORG = 'org-1'
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-12-17T10:00:00.000Z'
const ASSET = id(1)

const version = (n: number, kind: AssetVersion['kind'], mime: string, role?: string): AssetVersion => ({
  id: id(n),
  assetId: ASSET,
  kind,
  mime,
  sizeBytes: 1000 * n,
  params: role ? { role } : null,
  createdByJobId: role ? id(900 + n) : null,
  createdAt: now
})
const ORIGINAL = version(10, 'original', 'video/quicktime')
const THUMBNAIL = version(11, 'rendition', 'image/webp', 'thumbnail')
const PREVIEW = version(12, 'rendition', 'video/mp4', 'preview')

function detail(versions: AssetVersion[], overrides: Partial<AssetDetailData> = {}): AssetDetailData {
  return {
    id: ASSET,
    type: 'video',
    title: 'Harbor',
    projectId: null,
    source: 'upload',
    sourceUrl: null,
    sourceTitle: null,
    status: 'ready',
    mime: 'video/quicktime',
    sizeBytes: 10_000,
    durationMs: 5000,
    width: 1920,
    height: 1080,
    tagIds: [],
    duplicateOfId: null,
    thumbnailUrl: null,
    deletedAt: null,
    createdBy: 'user-1',
    createdAt: now,
    updatedAt: now,
    versions,
    ...overrides
  }
}

const server = vi.hoisted(() => ({ asset: null as unknown, get: vi.fn() }))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: 'en' }
  })
}))
vi.mock('../product-shell', () => ({ useWorkspaceId: () => 'org-1' }))
vi.mock('../../../common/components/go-link', () => ({
  GoLink: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>
}))
vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => server
}))

function renderDetail() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AssetDetail assetId={ASSET} projects={[]} tags={[]} onClose={() => undefined} onOpen={() => undefined} />
    </QueryClientProvider>
  )
}
const player = () => screen.findByTestId('asset-preview') as Promise<HTMLMediaElement>
const detailRequests = () => server.get.mock.calls.filter(([url]) => url === `/organizations/${ORG}/assets/${ASSET}`)

beforeEach(() => {
  server.asset = detail([ORIGINAL, THUMBNAIL])
  server.get.mockReset().mockImplementation(async (url: string) => {
    const download = /\/versions\/([^/]+)\/download$/.exec(url)
    if (download) return { url: `https://storage.example.test/${download[1]}`, expiresAt: now }
    return server.asset
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('@m1.2 P-2.4 documents in the library', () => {
  it('opens a Postfly document in Studio, and offers that for nothing else', async () => {
    server.asset = { ...detail([ORIGINAL]), type: 'doc', mime: 'application/vnd.postfly.doc' }
    renderDetail()
    const link = await screen.findByRole('link', { name: 'product:studio.openInStudio' })
    expect(link.getAttribute('href')).toBe(`/studio/${ASSET}`)

    cleanup()
    server.asset = { ...detail([ORIGINAL]), type: 'doc', mime: 'text/markdown' }
    renderDetail()
    await screen.findByText('product:library.detail.download')
    expect(screen.queryByRole('link', { name: 'product:studio.openInStudio' })).toBeNull()
  })
})

describe('@m1.3 C-1.5 where a collected asset came from', () => {
  it('links to the page it was saved from, by its title, and shows nothing for an upload', async () => {
    server.asset = detail([ORIGINAL], {
      source: 'extension',
      sourceUrl: 'https://example.com/gallery?page=2',
      sourceTitle: 'Gallery of the coast'
    })
    renderDetail()
    const link = await screen.findByTestId('asset-source-page')
    expect(link.textContent).toBe('Gallery of the coast')
    expect(link.getAttribute('href')).toBe('https://example.com/gallery?page=2')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')

    cleanup()
    server.asset = detail([ORIGINAL], { source: 'extension', sourceUrl: 'https://example.com/a', sourceTitle: null })
    renderDetail()
    expect((await screen.findByTestId('asset-source-page')).textContent).toBe('https://example.com/a')

    // Only a web address becomes a link: anything else stored there must not be clickable.
    for (const sourceUrl of [null, `${'java'}script:alert(1)`, 'data:text/html,<p>x</p>']) {
      cleanup()
      server.asset = detail([ORIGINAL], { sourceUrl })
      renderDetail()
      await screen.findByText('product:library.detail.download')
      expect(screen.queryByTestId('asset-source-page')).toBeNull()
    }
  })
})

describe('@m1.1 P-3.2 asset preview', () => {
  it('plays the converted preview when there is one, and keeps it out of the list of files', async () => {
    server.asset = detail([ORIGINAL, THUMBNAIL, PREVIEW])
    renderDetail()
    const video = await player()
    expect(video.getAttribute('src')).toBe(`https://storage.example.test/${PREVIEW.id}`)
    expect(video.dataset['version']).toBe('preview')
    expect(screen.getAllByRole('button', { name: /product:library\.detail\.downloadVersion/ })).toHaveLength(1)
    expect(screen.getAllByText(/video\/quicktime/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/video\/mp4/)).toBeNull()
  })

  it('plays the original until the preview is ready', async () => {
    renderDetail()
    const video = await player()
    expect(video.getAttribute('src')).toBe(`https://storage.example.test/${ORIGINAL.id}`)
    expect(video.dataset['version']).toBe('original')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('keeps looking for the preview of a video that was only just added, and switches to it unless it is playing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    server.asset = detail([ORIGINAL, THUMBNAIL], { createdAt: new Date().toISOString() })
    renderDetail()
    await player()
    const before = detailRequests().length
    await act(() => vi.advanceTimersByTimeAsync(PREVIEW_POLL_MS))
    expect(detailRequests().length).toBe(before + 1)
    expect(screen.getByTestId('asset-preview').dataset['version']).toBe('original')

    server.asset = detail([ORIGINAL, THUMBNAIL, PREVIEW], { createdAt: new Date().toISOString() })
    await act(() => vi.advanceTimersByTimeAsync(PREVIEW_POLL_MS + 100))
    expect(screen.getByTestId('asset-preview').dataset['version']).toBe('preview')
    const settled = detailRequests().length
    await act(() => vi.advanceTimersByTimeAsync(PREVIEW_POLL_MS * 3))
    expect(detailRequests().length).toBe(settled)
  })

  it('does not swap the file out from under someone who is already watching the original', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    server.asset = detail([ORIGINAL, THUMBNAIL], { createdAt: new Date().toISOString() })
    renderDetail()
    const video = await player()
    fireEvent.playing(video)
    server.asset = detail([ORIGINAL, THUMBNAIL, PREVIEW], { createdAt: new Date().toISOString() })
    const before = detailRequests().length
    await act(() => vi.advanceTimersByTimeAsync(PREVIEW_POLL_MS + 100))
    expect(detailRequests().length).toBe(before + 1)
    expect(screen.getByTestId('asset-preview')).toBe(video)
    expect(video.dataset['version']).toBe('original')
  })

  it('says a preview is on its way when the original cannot be played, then switches to it', async () => {
    renderDetail()
    const video = await player()
    vi.useFakeTimers()
    fireEvent.error(video)
    expect(screen.getByRole('status').textContent).toBe('product:library.detail.previewPending')
    expect(screen.queryByTestId('asset-preview')).toBeNull()

    // Looks again every few seconds while it waits.
    const before = detailRequests().length
    await act(() => vi.advanceTimersByTimeAsync(PREVIEW_POLL_MS))
    expect(detailRequests().length).toBe(before + 1)
    expect(screen.getByRole('status')).toBeTruthy()

    server.asset = detail([ORIGINAL, THUMBNAIL, PREVIEW])
    await act(() => vi.advanceTimersByTimeAsync(PREVIEW_POLL_MS))
    await act(() => vi.advanceTimersByTimeAsync(100))
    expect(screen.getByTestId('asset-preview').dataset['version']).toBe('preview')
    expect(screen.queryByRole('status')).toBeNull()

    // Once the preview plays, the panel stops asking.
    const settled = detailRequests().length
    await act(() => vi.advanceTimersByTimeAsync(PREVIEW_POLL_MS * 3))
    expect(detailRequests().length).toBe(settled)
  })

  it('says so when even the preview cannot be played, without asking the server again and again', async () => {
    server.asset = detail([ORIGINAL, PREVIEW])
    renderDetail()
    const video = await player()
    vi.useFakeTimers()
    fireEvent.error(video)
    expect(screen.getByRole('status').textContent).toBe('product:library.detail.previewUnavailable')
    const before = detailRequests().length
    await act(() => vi.advanceTimersByTimeAsync(PREVIEW_POLL_MS * 3))
    expect(detailRequests().length).toBe(before)
  })

  it('prefers a preview for audio too, next to the waveform', async () => {
    server.asset = detail([version(10, 'original', 'audio/aiff'), version(12, 'rendition', 'audio/mp4', 'preview')], {
      type: 'audio',
      mime: 'audio/aiff',
      width: null,
      height: null
    })
    renderDetail()
    const audio = await player()
    expect(audio.tagName).toBe('AUDIO')
    expect(audio.getAttribute('src')).toBe(`https://storage.example.test/${id(12)}`)
    fireEvent.error(audio)
    expect(screen.getByRole('status').textContent).toBe('product:library.detail.previewUnavailable')
  })

  it('shows a picture from its original and ignores stray preview renditions', async () => {
    server.asset = detail([version(10, 'original', 'image/png'), version(12, 'rendition', 'video/mp4', 'preview')], {
      type: 'image',
      mime: 'image/png',
      durationMs: null
    })
    renderDetail()
    const image = await screen.findByTestId('asset-preview')
    expect(image.tagName).toBe('IMG')
    expect(image.getAttribute('src')).toBe(`https://storage.example.test/${id(10)}`)
  })

  describe('as a viewer (D-074)', () => {
    const picture = (n: number, title: string) => {
      const { versions: _versions, ...asset } = detail([], { id: id(n), title, type: 'image', mime: 'image/png' })
      return asset
    }
    const SIBLINGS = [picture(2, 'Before'), picture(1, 'Harbor'), picture(3, 'After')]

    function renderViewer(assetId = ASSET) {
      const onOpen = vi.fn()
      const onClose = vi.fn()
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const view = (current: string) => (
        <QueryClientProvider client={client}>
          <AssetDetail
            assetId={current}
            projects={[]}
            tags={[]}
            siblings={SIBLINGS}
            onClose={onClose}
            onOpen={onOpen}
          />
        </QueryClientProvider>
      )
      const result = render(view(assetId))
      return { onOpen, onClose, show: (current: string) => result.rerender(view(current)) }
    }

    beforeEach(() => {
      window.localStorage.clear()
      server.asset = detail([version(10, 'original', 'image/png')], { type: 'image', mime: 'image/png' })
    })

    it('puts the asset on a stage of its own, with the details in a panel beside it', async () => {
      renderViewer()
      const image = await screen.findByTestId('asset-preview')
      expect(screen.getByTestId('asset-stage').contains(image)).toBe(true)
      expect(screen.getByTestId('asset-info').contains(image)).toBe(false)
      expect(screen.getByRole('heading', { name: 'Harbor' })).toBeTruthy()
      expect(screen.getByTestId('asset-position').textContent).toContain('"index":2')
      expect(screen.getByTestId('asset-position').textContent).toContain('"total":3')
    })

    it('moves to the previous and the next asset with the buttons, the arrow keys and the filmstrip', async () => {
      const { onOpen } = renderViewer()
      await screen.findByTestId('asset-preview')
      fireEvent.click(screen.getByRole('button', { name: 'product:library.viewer.next' }))
      expect(onOpen).toHaveBeenLastCalledWith(id(3))
      fireEvent.click(screen.getByRole('button', { name: 'product:library.viewer.previous' }))
      expect(onOpen).toHaveBeenLastCalledWith(id(2))
      fireEvent.keyDown(screen.getByTestId('asset-detail'), { key: 'ArrowRight' })
      expect(onOpen).toHaveBeenLastCalledWith(id(3))
      fireEvent.keyDown(screen.getByTestId('asset-detail'), { key: 'ArrowLeft' })
      expect(onOpen).toHaveBeenLastCalledWith(id(2))

      const strip = screen.getByTestId('asset-filmstrip')
      expect(strip.querySelector('[aria-current=true]')?.getAttribute('aria-label')).toBe('Harbor')
      fireEvent.click(screen.getByRole('button', { name: 'After' }))
      expect(onOpen).toHaveBeenLastCalledWith(id(3))
    })

    it('stops at the ends, and leaves the arrow keys alone while a name is being typed', async () => {
      const { onOpen, show } = renderViewer(id(2))
      await screen.findByTestId('asset-preview')
      expect(
        (screen.getByRole('button', { name: 'product:library.viewer.previous' }) as HTMLButtonElement).disabled
      ).toBe(true)
      fireEvent.keyDown(screen.getByTestId('asset-detail'), { key: 'ArrowLeft' })
      expect(onOpen).not.toHaveBeenCalled()

      show(id(3))
      expect((screen.getByRole('button', { name: 'product:library.viewer.next' }) as HTMLButtonElement).disabled).toBe(
        true
      )
      fireEvent.keyDown(await screen.findByRole('textbox'), { key: 'ArrowLeft' })
      expect(onOpen).not.toHaveBeenCalled()
    })

    it('shows only the asset in full screen, and Escape leaves full screen before it closes the viewer', async () => {
      const { onClose } = renderViewer()
      await screen.findByTestId('asset-preview')
      const viewer = screen.getByTestId('asset-detail')
      fireEvent.keyDown(viewer, { key: 'f' })
      expect(viewer.dataset['fullscreen']).toBe('true')
      expect(screen.queryByTestId('asset-info')).toBeNull()
      expect(screen.queryByTestId('asset-filmstrip')).toBeNull()
      expect(screen.getByTestId('asset-preview')).toBeTruthy()
      // Turning pages still works there.
      expect(screen.getByRole('button', { name: 'product:library.viewer.next' })).toBeTruthy()

      fireEvent.keyDown(viewer, { key: 'Escape' })
      expect(viewer.dataset['fullscreen']).toBe('false')
      expect(onClose).not.toHaveBeenCalled()
      expect(screen.getByTestId('asset-info')).toBeTruthy()

      fireEvent.keyDown(viewer, { key: 'Escape' })
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('hides the details panel on request and remembers that on this device', async () => {
      renderViewer()
      await screen.findByTestId('asset-preview')
      const toggle = screen.getByRole('button', { name: 'product:library.viewer.details' })
      expect(toggle.getAttribute('aria-pressed')).toBe('true')
      fireEvent.click(toggle)
      expect(screen.queryByTestId('asset-info')).toBeNull()
      expect(window.localStorage.getItem(VIEWER_INFO_KEY)).toBe('closed')
      cleanup()
      renderViewer()
      await screen.findByTestId('asset-preview')
      expect(screen.queryByTestId('asset-info')).toBeNull()
    })

    it('has no paging without a list to page through', async () => {
      renderDetail()
      await screen.findByTestId('asset-preview')
      expect(screen.queryByTestId('asset-position')).toBeNull()
      expect(screen.queryByTestId('asset-filmstrip')).toBeNull()
      expect((screen.getByRole('button', { name: 'product:library.viewer.next' }) as HTMLButtonElement).disabled).toBe(
        true
      )
    })
  })
})
