import type { ReactNode } from 'react'

import { StrictMode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { UploadsProvider, useUploads } from './uploads'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-12-17T10:00:00.000Z'
const server = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }))

vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => server
}))

const asset = (n: number, title: string) => ({
  id: id(n),
  type: 'image',
  title,
  projectId: null,
  source: 'upload',
  sourceUrl: null,
  sourceTitle: null,
  status: 'processing',
  mime: 'image/png',
  sizeBytes: 4,
  durationMs: null,
  width: null,
  height: null,
  tagIds: [],
  duplicateOfId: null,
  thumbnailUrl: null,
  deletedAt: null,
  createdBy: 'user-1',
  createdAt: now,
  updatedAt: now
})

let uploads: ReturnType<typeof useUploads>
function Probe() {
  uploads = useUploads()
  return <output>{uploads.items.map(item => `${item.name}:${item.state}`).join(' ')}</output>
}

/** 和应用一样在 StrictMode 里渲染：开发模式下 effect 会先清理再重跑一遍。 */
function renderProvider(wrap: (children: ReactNode) => ReactNode = children => children) {
  const client = new QueryClient()
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  const view = render(
    wrap(
      <QueryClientProvider client={client}>
        <UploadsProvider organizationId="org-1">
          <Probe />
        </UploadsProvider>
      </QueryClientProvider>
    )
  )
  return { ...view, invalidate }
}
const file = (name: string) => new File([new Uint8Array(4)], name, { type: 'image/png' })
const created = () => server.post.mock.calls.filter(([url]) => url === '/organizations/org-1/uploads')

beforeEach(() => {
  let next = 0
  server.get.mockReset()
  server.post.mockReset().mockImplementation(async (url: string, body: { filename?: string }) => {
    if (url.endsWith('/uploads')) {
      next += 1
      return { uploadId: id(100 + next), assetId: id(next), partSize: 8 * 1024 * 1024, partCount: 1, expiresAt: now }
    }
    if (url.endsWith('/parts')) return { parts: [{ partNumber: 1, url: 'https://storage.example.test/part-1' }] }
    return { asset: asset(1, body.filename ?? 'file'), jobId: id(900) }
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 200, headers: { etag: '"etag-1"' } }))
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('@m1.1 P-2.2 UploadsProvider', () => {
  it('uploads in development too, where React mounts every effect twice', async () => {
    const { invalidate } = renderProvider(children => <StrictMode>{children}</StrictMode>)
    act(() => uploads.start([file('a.png')]))
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('a.png:done'))
    expect(created()).toHaveLength(1)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(invalidate).toHaveBeenCalledWith({ queryKey: expect.arrayContaining(['org-1']) })
  })

  it('sends the chosen project and tags with every file of a batch, and nothing extra otherwise', async () => {
    renderProvider()
    act(() => uploads.add([file('a.png'), file('b.png')]))
    expect(uploads.pending?.files.map(pending => pending.name)).toEqual(['a.png', 'b.png'])
    expect(created()).toHaveLength(0)

    act(() => uploads.confirmPending({ projectId: id(50), tagIds: [id(60), id(61)] }))
    expect(uploads.pending).toBeNull()
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('a.png:done b.png:done'))
    expect(created().map(([, body]) => body)).toEqual([
      {
        filename: 'a.png',
        mime: 'image/png',
        sizeBytes: 4,
        source: 'upload',
        projectId: id(50),
        tagIds: [id(60), id(61)]
      },
      {
        filename: 'b.png',
        mime: 'image/png',
        sizeBytes: 4,
        source: 'upload',
        projectId: id(50),
        tagIds: [id(60), id(61)]
      }
    ])

    act(() => uploads.add([file('c.png')]))
    await waitFor(() => expect(created()).toHaveLength(3))
    expect(created()[2]?.[1]).toEqual({ filename: 'c.png', mime: 'image/png', sizeBytes: 4, source: 'upload' })
  })

  it('cancels what is still uploading when the workspace goes away', async () => {
    let signal: AbortSignal | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => {
        signal = init.signal ?? undefined
        return new Promise(() => undefined)
      })
    )
    const { unmount } = renderProvider()
    act(() => uploads.start([file('a.png')]))
    await waitFor(() => expect(signal).toBeDefined())
    unmount()
    expect(signal?.aborted).toBe(true)
  })
})
