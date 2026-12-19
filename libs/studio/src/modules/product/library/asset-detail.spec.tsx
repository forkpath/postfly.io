import type { AssetDetail as AssetDetailData, AssetVersion } from '@libs/asset-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AssetDetail, PREVIEW_POLL_MS } from './asset-detail'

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
})
