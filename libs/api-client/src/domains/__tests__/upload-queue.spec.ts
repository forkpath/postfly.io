import type { ApiClient } from '../../lib/client'
import type { UploadJournal } from '../upload-queue'
import type { PendingUpload, UploadCandidate } from '../upload-scheduler'

import { describe, expect, it, vi } from 'vitest'

import { createUploadQueueScheduler } from '../upload-queue'

const organizationId = 'org-1'
const uploadId = '11111111-1111-4111-8111-111111111111'
const assetId = '22222222-2222-4222-8222-222222222222'
const jobId = '33333333-3333-4333-8333-333333333333'
const projectId = '44444444-4444-4444-8444-444444444444'
const now = '2026-12-19T00:00:00.000Z'
const SIZE = 9000

const asset = {
  id: assetId,
  type: 'video',
  title: 'clip',
  projectId: null,
  source: 'upload',
  sourceUrl: null,
  sourceTitle: null,
  status: 'processing',
  mime: 'video/quicktime',
  sizeBytes: SIZE,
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
}
const session = { uploadId, assetId, partSize: SIZE, partCount: 1, expiresAt: now }

/** A file on the device: the whole file is its only part. */
const deviceFile = (): UploadCandidate => ({
  name: 'clip.mov',
  mime: 'video/quicktime',
  size: SIZE,
  open: () => ({ size: SIZE, slice: () => 'the file' })
})

function server(uploadedParts: Array<{ partNumber: number; etag: string; sizeBytes: number }>) {
  const get = vi.fn(async () => ({ ...session, uploadedParts }))
  const post = vi.fn(async (url: string, body: { partNumbers?: number[] }) => {
    if (url.endsWith('/uploads')) return session
    if (url.endsWith('/parts')) {
      return { parts: body.partNumbers?.map(partNumber => ({ partNumber, url: `https://s3.test/part/${partNumber}` })) }
    }
    return { asset, jobId }
  })
  return { api: { get, post } as unknown as ApiClient, get, post }
}

function journalWith(pending: PendingUpload[]) {
  return {
    load: vi.fn(async () => pending),
    started: vi.fn(),
    ended: vi.fn()
  } satisfies UploadJournal
}

const finished = (scheduler: { getSnapshot(): Array<{ state: string }> }) =>
  vi.waitFor(() => expect(scheduler.getSnapshot().map(item => item.state)).toEqual(['done']))

describe('@m1.4 C-2.3 the upload queue after an app restart', () => {
  it('finishes an upload whose file the system sent while the app was gone, without sending it again', async () => {
    const { api, get, post } = server([{ partNumber: 1, etag: 'sent-by-system', sizeBytes: SIZE }])
    const journal = journalWith([{ uploadId, candidate: deviceFile(), destination: {} }])
    const transport = vi.fn()
    const onDone = vi.fn()

    const { scheduler } = createUploadQueueScheduler(api, organizationId, {
      options: { transport, singlePart: true, journal },
      onDone
    })
    await finished(scheduler)

    expect(journal.load).toHaveBeenCalledWith(organizationId)
    expect(get).toHaveBeenCalledWith(`/organizations/org-1/uploads/${uploadId}`, expect.anything())
    expect(transport).not.toHaveBeenCalled()
    expect(post).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledWith(
      `/organizations/org-1/uploads/${uploadId}/complete`,
      { parts: [{ partNumber: 1, etag: 'sent-by-system' }] },
      expect.anything()
    )
    expect(journal.ended).toHaveBeenCalledWith(organizationId, uploadId)
    expect(journal.started).not.toHaveBeenCalled()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('sends the file again under the same upload when the system did not get to finish it', async () => {
    const { api, post } = server([])
    const journal = journalWith([{ uploadId, candidate: deviceFile(), destination: {} }])
    const transport = vi.fn(async () => 'sent-now')

    const { scheduler } = createUploadQueueScheduler(api, organizationId, {
      options: { transport, singlePart: true, journal }
    })
    await finished(scheduler)

    expect(transport).toHaveBeenCalledTimes(1)
    expect(transport).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://s3.test/part/1', body: 'the file' }))
    expect(post).not.toHaveBeenCalledWith('/organizations/org-1/uploads', expect.anything(), expect.anything())
    expect(journal.ended).toHaveBeenCalledWith(organizationId, uploadId)
  })

  it('records a new upload as one whole-file part and forgets it once it is in the library', async () => {
    const { api, post } = server([])
    const journal = journalWith([])
    const candidate = deviceFile()

    const { scheduler } = createUploadQueueScheduler(api, organizationId, {
      options: { transport: vi.fn(async () => 'etag'), singlePart: true, journal }
    })
    scheduler.start([candidate], { projectId })
    await finished(scheduler)

    expect(post).toHaveBeenCalledWith(
      '/organizations/org-1/uploads',
      expect.objectContaining({
        filename: 'clip.mov',
        mime: 'video/quicktime',
        singlePart: true,
        projectId,
        sizeBytes: SIZE
      }),
      expect.anything()
    )
    expect(journal.started).toHaveBeenCalledWith(organizationId, {
      uploadId,
      candidate,
      destination: { projectId }
    })
    expect(journal.ended).toHaveBeenCalledWith(organizationId, uploadId)
  })

  it('@m1.4 C-4.1 files a photo taken in the app as captured, and a chosen file as uploaded', async () => {
    const { api, post } = server([])
    const { scheduler } = createUploadQueueScheduler(api, organizationId, {
      options: { transport: vi.fn(async () => 'etag'), singlePart: true }
    })

    scheduler.start([{ ...deviceFile(), source: 'capture' }])
    await finished(scheduler)

    expect(post).toHaveBeenCalledWith(
      '/organizations/org-1/uploads',
      expect.objectContaining({ filename: 'clip.mov', source: 'capture' }),
      expect.anything()
    )

    const chosen = server([])
    const second = createUploadQueueScheduler(chosen.api, organizationId, {
      options: { transport: vi.fn(async () => 'etag'), singlePart: true }
    })
    second.scheduler.start([deviceFile()])
    await finished(second.scheduler)

    expect(chosen.post).toHaveBeenCalledWith(
      '/organizations/org-1/uploads',
      expect.objectContaining({ source: 'upload' }),
      expect.anything()
    )
  })

  it('starts nothing from the journal once the queue has been torn down, and survives a journal that cannot be read', async () => {
    const { api, get } = server([])
    let release: (pending: PendingUpload[]) => void = () => undefined
    const slow = {
      load: vi.fn(() => new Promise<PendingUpload[]>(resolve => (release = resolve))),
      started: vi.fn(),
      ended: vi.fn()
    } satisfies UploadJournal

    const torn = createUploadQueueScheduler(api, organizationId, { options: { journal: slow } })
    torn.dispose()
    release([{ uploadId, candidate: deviceFile(), destination: {} }])
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(torn.scheduler.getSnapshot()).toEqual([])
    expect(get).not.toHaveBeenCalled()

    const broken = { ...slow, load: vi.fn(async () => Promise.reject(new Error('storage unavailable'))) }
    const { scheduler } = createUploadQueueScheduler(api, organizationId, {
      options: { transport: vi.fn(async () => 'etag'), journal: broken }
    })
    scheduler.start([deviceFile()])
    await finished(scheduler)
  })
})
