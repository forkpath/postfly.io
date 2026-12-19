import {
  ASSET_BATCH_MAX,
  ASSET_CREATED_EVENT,
  ASSET_SOURCE_TITLE_MAX_LENGTH,
  assetBatchReqSchema,
  assetCreatedPayloadSchema,
  assetSchema,
  assetStorageKey,
  assetTypeFromMime,
  canTransitionJob,
  completeUploadReqSchema,
  createProjectReqSchema,
  createSavedViewReqSchema,
  createTagReqSchema,
  createUploadReqSchema,
  cursorPageResSchema,
  DOC_CHANGED_EVENT,
  entityParamsSchema,
  INGEST_MAX_TAGS,
  INGEST_URL_MAX_LENGTH,
  ingestImageInputSchema,
  ingestImageReqSchema,
  ingestUrlInputSchema,
  ingestUrlReqSchema,
  isJobTerminal,
  JOB_DISPATCH_EVENT,
  JOB_FINISHED_EVENT,
  JOB_QUEUE_TRIGGERS,
  JOB_QUEUES,
  JOB_TYPES,
  jobDispatchPayloadSchema,
  jobFinishedPayloadSchema,
  jobQueueName,
  jobQueueOf,
  jobUpdatedPayloadSchema,
  listAssetsReqSchema,
  markNotificationsReadReqSchema,
  NOTIFY_JOB_TYPES,
  organizationChannel,
  planUploadParts,
  pushLocaleOf,
  registerPushDeviceReqSchema,
  removePushDeviceReqSchema,
  sanitizeUploadFilename,
  savedViewRangeStart,
  signUploadPartsReqSchema,
  updateAssetReqSchema,
  updateProjectReqSchema,
  updateSavedViewReqSchema,
  updateTagReqSchema,
  UPLOAD_DEFAULT_PART_SIZE,
  UPLOAD_MAX_FILE_SIZE,
  UPLOAD_MAX_PART_COUNT,
  uploadPartRange,
  userChannel
} from '../index'

const now = '2026-12-15T00:00:00.000Z'
const ASSET_ID = '0b9c6d2e-4a51-4c1e-9f0a-1c2d3e4f5a6b'
const VERSION_ID = '1b9c6d2e-4a51-4c1e-9f0a-1c2d3e4f5a6b'
const JOB_ID = '2b9c6d2e-4a51-4c1e-9f0a-1c2d3e4f5a6b'

describe('@m0 asset schemas', () => {
  const asset = {
    id: ASSET_ID,
    type: 'image',
    title: 'Cover',
    projectId: null,
    source: 'upload',
    sourceUrl: null,
    sourceTitle: null,
    status: 'processing',
    mime: 'image/png',
    sizeBytes: 1024,
    durationMs: null,
    width: null,
    height: null,
    tagIds: [],
    duplicateOfId: null,
    thumbnailUrl: null,
    deletedAt: null,
    createdBy: 'user_1',
    createdAt: now,
    updatedAt: now
  }

  it('accepts an asset and rejects ownership smuggled in by a client', () => {
    expect(assetSchema.parse(asset)).toEqual(asset)
    expect(assetSchema.safeParse({ ...asset, id: 'not-a-uuid' }).success).toBe(false)
    expect(updateAssetReqSchema.safeParse({ title: 'x', organizationId: 'org_other' }).success).toBe(false)
    expect(
      createUploadReqSchema.safeParse({ filename: 'a.png', mime: 'image/png', sizeBytes: 1, userId: 'someone' }).success
    ).toBe(false)
  })

  it('rejects unknown types and statuses', () => {
    expect(assetSchema.safeParse({ ...asset, type: 'archive' }).success).toBe(false)
    expect(assetSchema.safeParse({ ...asset, status: 'deleted' }).success).toBe(false)
  })

  it.each([
    ['image/png', 'image'],
    ['IMAGE/HEIC', 'image'],
    ['video/mp4', 'video'],
    ['audio/mpeg', 'audio'],
    ['text/markdown; charset=utf-8', 'doc'],
    ['text/plain', 'doc']
  ])('maps %s to %s', (mime, type) => {
    expect(assetTypeFromMime(mime)).toBe(type)
  })

  it.each(['application/x-msdownload', 'application/zip', 'image/', '', 'text/css'])('does not accept %s', mime => {
    expect(assetTypeFromMime(mime)).toBeNull()
  })

  it('bounds list pages and applies the default limit', () => {
    expect(listAssetsReqSchema.parse({})).toEqual({ limit: 50 })
    expect(listAssetsReqSchema.parse({ limit: '20', type: 'video' })).toEqual({ limit: 20, type: 'video' })
    expect(listAssetsReqSchema.safeParse({ limit: 101 }).success).toBe(false)
    expect(listAssetsReqSchema.safeParse({ limit: 0 }).success).toBe(false)
    expect(listAssetsReqSchema.safeParse({ organizationId: 'forged' }).success).toBe(false)
    expect(entityParamsSchema.safeParse({ organizationId: 'org_1', id: 'nope' }).success).toBe(false)
    expect(entityParamsSchema.parse({ organizationId: 'org_1', id: ASSET_ID })).toEqual({
      organizationId: 'org_1',
      id: ASSET_ID
    })
  })

  it('requires at least one field when updating', () => {
    expect(updateAssetReqSchema.safeParse({}).success).toBe(false)
    expect(updateAssetReqSchema.parse({ title: '  New  ' })).toEqual({ title: 'New' })
    expect(updateAssetReqSchema.parse({ projectId: null })).toEqual({ projectId: null })
  })

  it('builds a typed cursor page', () => {
    const page = cursorPageResSchema(assetSchema).parse({ items: [asset], nextCursor: null })
    expect(page.items).toHaveLength(1)
  })
})

describe('@m0 project and tag schemas', () => {
  it('trims names and validates colours', () => {
    expect(createProjectReqSchema.parse({ name: '  Launch  ' })).toEqual({ name: 'Launch' })
    expect(createProjectReqSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(createProjectReqSchema.safeParse({ name: 'a', color: 'green' }).success).toBe(false)
    expect(createTagReqSchema.parse({ name: 'draft', color: '#56673A' })).toEqual({ name: 'draft', color: '#56673A' })
    expect(createTagReqSchema.safeParse({ name: 'x'.repeat(41) }).success).toBe(false)
  })

  it('rejects empty updates', () => {
    expect(updateProjectReqSchema.safeParse({}).success).toBe(false)
    expect(updateTagReqSchema.safeParse({}).success).toBe(false)
    expect(updateProjectReqSchema.parse({ sortOrder: 3 })).toEqual({ sortOrder: 3 })
    expect(updateTagReqSchema.parse({ color: null })).toEqual({ color: null })
  })
})

describe('@m0 jobs', () => {
  it('derives the queue from every job type', () => {
    for (const type of JOB_TYPES) {
      expect(JOB_QUEUES).toContain(jobQueueOf(type))
    }
    expect(jobQueueOf('media.extract-metadata')).toBe('media')
  })

  it('only allows forward transitions and retries', () => {
    expect(canTransitionJob('queued', 'running')).toBe(true)
    expect(canTransitionJob('running', 'succeeded')).toBe(true)
    expect(canTransitionJob('running', 'queued')).toBe(true)
    expect(canTransitionJob('failed', 'queued')).toBe(true)
    expect(canTransitionJob('succeeded', 'running')).toBe(false)
    expect(canTransitionJob('canceled', 'queued')).toBe(false)
    expect(canTransitionJob('queued', 'succeeded')).toBe(false)
  })

  it('knows terminal statuses', () => {
    expect(isJobTerminal('succeeded')).toBe(true)
    expect(isJobTerminal('failed')).toBe(true)
    expect(isJobTerminal('running')).toBe(false)
  })
})

describe('@m0 upload planning', () => {
  it('uses the default part size for ordinary files', () => {
    expect(planUploadParts(1)).toEqual({ partSize: UPLOAD_DEFAULT_PART_SIZE, partCount: 1 })
    expect(planUploadParts(UPLOAD_DEFAULT_PART_SIZE)).toEqual({ partSize: UPLOAD_DEFAULT_PART_SIZE, partCount: 1 })
    expect(planUploadParts(UPLOAD_DEFAULT_PART_SIZE + 1).partCount).toBe(2)
  })

  it('@m1.4 C-2.3 plans one part of the whole size when a single part is asked for', () => {
    const size = UPLOAD_DEFAULT_PART_SIZE * 60 + 123
    expect(planUploadParts(size, { singlePart: true })).toEqual({ partSize: size, partCount: 1 })
    expect(planUploadParts(UPLOAD_MAX_FILE_SIZE, { singlePart: true }).partCount).toBe(1)
    expect(() => planUploadParts(UPLOAD_MAX_FILE_SIZE + 1, { singlePart: true })).toThrow(RangeError)
    expect(
      createUploadReqSchema.parse({ filename: 'a.mp4', mime: 'video/mp4', sizeBytes: size, singlePart: true })
        .singlePart
    ).toBe(true)
  })

  it('grows the part size instead of exceeding the part-count limit', () => {
    const huge = UPLOAD_DEFAULT_PART_SIZE * UPLOAD_MAX_PART_COUNT + 1
    const plan = planUploadParts(huge)
    expect(plan.partSize).toBe(UPLOAD_DEFAULT_PART_SIZE * 2)
    expect(plan.partCount).toBeLessThanOrEqual(UPLOAD_MAX_PART_COUNT)
  })

  it('rejects sizes that are not positive integers', () => {
    expect(() => planUploadParts(0)).toThrow(RangeError)
    expect(() => planUploadParts(1.5)).toThrow(RangeError)
  })

  it('computes part ranges that cover the file exactly once', () => {
    const size = UPLOAD_DEFAULT_PART_SIZE * 2 + 10
    const { partSize, partCount } = planUploadParts(size)
    const ranges = Array.from({ length: partCount }, (_, index) => uploadPartRange(size, partSize, index + 1))
    expect(ranges[0]).toEqual({ start: 0, end: partSize })
    expect(ranges.at(-1)).toEqual({ start: partSize * 2, end: size })
    expect(ranges.reduce((total, range) => total + range.end - range.start, 0)).toBe(size)
    expect(() => uploadPartRange(size, partSize, partCount + 1)).toThrow(RangeError)
    expect(() => uploadPartRange(size, partSize, 0)).toThrow(RangeError)
  })

  it('validates upload requests', () => {
    const parsed = createUploadReqSchema.parse({ filename: 'a.png', mime: 'image/png', sizeBytes: 10 })
    expect(parsed.source).toBe('upload')
    expect(parsed.sourceTitle).toBeUndefined()
    // The page an extension capture came from: the title is trimmed and cut, never a reason to refuse.
    const captured = createUploadReqSchema.parse({
      filename: 'a.png',
      mime: 'image/png',
      sizeBytes: 10,
      source: 'extension',
      sourceUrl: 'https://blog.example.test/post',
      sourceTitle: `  ${'t'.repeat(ASSET_SOURCE_TITLE_MAX_LENGTH + 50)}  `
    })
    expect(captured.sourceTitle).toBe('t'.repeat(ASSET_SOURCE_TITLE_MAX_LENGTH))
    // The source is shown as a link on the web, so only a web address is taken.
    for (const sourceUrl of ['not a url', 'javascript:alert(1)', 'data:text/html,x', 'chrome://extensions']) {
      expect(
        createUploadReqSchema.safeParse({ filename: 'a.png', mime: 'image/png', sizeBytes: 10, sourceUrl }).success,
        sourceUrl
      ).toBe(false)
    }
    expect(
      createUploadReqSchema.safeParse({ filename: 'a.png', mime: 'image/png', sizeBytes: UPLOAD_MAX_FILE_SIZE + 1 })
        .success
    ).toBe(false)
    expect(createUploadReqSchema.safeParse({ filename: '', mime: 'image/png', sizeBytes: 1 }).success).toBe(false)
    expect(signUploadPartsReqSchema.safeParse({ partNumbers: [] }).success).toBe(false)
    expect(signUploadPartsReqSchema.safeParse({ partNumbers: [0] }).success).toBe(false)
    expect(signUploadPartsReqSchema.parse({ partNumbers: [1, 2] })).toEqual({ partNumbers: [1, 2] })
  })

  it('rejects duplicate part numbers on completion', () => {
    expect(completeUploadReqSchema.safeParse({ parts: [{ partNumber: 1, etag: 'a' }] }).success).toBe(true)
    expect(
      completeUploadReqSchema.safeParse({
        parts: [
          { partNumber: 1, etag: 'a' },
          { partNumber: 1, etag: 'b' }
        ]
      }).success
    ).toBe(false)
    expect(completeUploadReqSchema.safeParse({ parts: [] }).success).toBe(false)
  })
})

describe('@m0 storage keys', () => {
  it('removes path segments and control characters from file names', () => {
    expect(sanitizeUploadFilename('../../etc/passwd')).toBe('passwd')
    expect(sanitizeUploadFilename('C:\\Users\\me\\My  Photo.png')).toBe('My Photo.png')
    expect(sanitizeUploadFilename('..hidden')).toBe('hidden')
    expect(sanitizeUploadFilename('a\u0000b\n.png')).toBe('ab.png')
    expect(sanitizeUploadFilename('封面 图.jpg')).toBe('封面 图.jpg')
    expect(sanitizeUploadFilename('a\n/b.png')).toBe('b.png')
    expect(sanitizeUploadFilename('///')).toBe('file')
  })

  it('scopes every key to the organization', () => {
    expect(
      assetStorageKey({ organizationId: 'org_1', assetId: 'a1', versionId: 'v1', filename: '../x/cover.png' })
    ).toBe('org/org_1/asset/a1/v1/cover.png')
  })

  it('refuses ids that could escape the prefix', () => {
    expect(() => assetStorageKey({ organizationId: 'org/../x', assetId: 'a', versionId: 'v', filename: 'f' })).toThrow(
      RangeError
    )
    expect(() => assetStorageKey({ organizationId: 'org', assetId: '', versionId: 'v', filename: 'f' })).toThrow(
      RangeError
    )
  })
})

describe('@m0 events', () => {
  it('validates event payloads', () => {
    expect(
      assetCreatedPayloadSchema.safeParse({
        assetId: ASSET_ID,
        versionId: VERSION_ID,
        jobId: JOB_ID,
        type: 'image',
        source: 'upload',
        projectId: null
      }).success
    ).toBe(true)
    expect(
      jobUpdatedPayloadSchema.safeParse({
        jobId: JOB_ID,
        type: 'media.extract-metadata',
        status: 'running',
        progress: 40,
        assetId: ASSET_ID,
        error: null
      }).success
    ).toBe(true)
    expect(
      jobUpdatedPayloadSchema.safeParse({
        jobId: JOB_ID,
        type: 'media.extract-metadata',
        status: 'running',
        progress: 101,
        assetId: null,
        error: null
      }).success
    ).toBe(false)
  })

  it('names realtime channels by owner', () => {
    expect(userChannel('u1')).toBe('user:u1')
    expect(organizationChannel('o1')).toBe('org:o1')
  })

  it('names one queue per group and binds the events that start its work', () => {
    expect(JOB_QUEUES.map(jobQueueName)).toEqual([
      'jobs.media',
      'jobs.ai',
      'jobs.flow',
      'jobs.ingest',
      'jobs.publish',
      'jobs.index',
      'jobs.notify'
    ])
    expect(Object.keys(JOB_QUEUE_TRIGGERS)).toEqual([...JOB_QUEUES])
    expect(JOB_QUEUE_TRIGGERS.media).toEqual([ASSET_CREATED_EVENT])
    // Saved documents are followed by the index group (word count, search text).
    expect(JOB_QUEUE_TRIGGERS.index).toEqual([DOC_CHANGED_EVENT])
    // Finished jobs are followed by the notify group, which tells their owner.
    expect(JOB_QUEUE_TRIGGERS.notify).toEqual([JOB_FINISHED_EVENT])
    expect(jobDispatchPayloadSchema.safeParse({ jobId: JOB_ID }).success).toBe(true)
    expect(jobDispatchPayloadSchema.safeParse({ jobId: 'job-1' }).success).toBe(false)
    expect(JOB_DISPATCH_EVENT).toBe('job.dispatch')
  })
})

describe('@m1.1 library schemas', () => {
  const TAG_ID = '3b9c6d2e-4a51-4c1e-9f0a-1c2d3e4f5a6b'

  it('P-4.1 reads the Library filter from a query string', () => {
    expect(
      listAssetsReqSchema.parse({
        types: 'video,image',
        tagIds: `${TAG_ID},${ASSET_ID}`,
        projectId: 'none',
        createdFrom: now,
        q: '  teaser ',
        trashed: 'false'
      })
    ).toEqual({
      limit: 50,
      types: ['video', 'image'],
      tagIds: [TAG_ID, ASSET_ID],
      projectId: 'none',
      createdFrom: now,
      q: 'teaser',
      trashed: false
    })
    // Repeated parameters arrive as arrays; the M0 single-value parameters still parse.
    expect(listAssetsReqSchema.parse({ types: ['audio'], type: 'doc', tagId: TAG_ID })).toMatchObject({
      types: ['audio'],
      type: 'doc',
      tagId: TAG_ID
    })
    for (const bad of [
      { types: 'video,pdf' },
      { types: '' },
      { tagIds: 'not-a-uuid' },
      { projectId: 'all' },
      { createdFrom: '2026-12-15' },
      { q: '   ' },
      { trashed: 'yes' },
      { organizationId: 'org_2' }
    ]) {
      expect(listAssetsReqSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false)
    }
  })

  it('P-4.3 accepts one well-formed batch action over a bounded list of ids', () => {
    const ids = [ASSET_ID]
    for (const action of [
      { type: 'move', projectId: null },
      { type: 'move', projectId: TAG_ID },
      { type: 'addTags', tagIds: [TAG_ID] },
      { type: 'removeTags', tagIds: [TAG_ID] },
      { type: 'trash' },
      { type: 'restore' },
      { type: 'purge' }
    ]) {
      expect(assetBatchReqSchema.safeParse({ ids, action }).success, action.type).toBe(true)
    }
    for (const bad of [
      { ids: [], action: { type: 'trash' } },
      { ids: Array.from({ length: ASSET_BATCH_MAX + 1 }, () => ASSET_ID), action: { type: 'trash' } },
      { ids: ['x'], action: { type: 'trash' } },
      { ids, action: { type: 'delete' } },
      { ids, action: { type: 'move' } },
      { ids, action: { type: 'addTags', tagIds: [] } },
      { ids, action: { type: 'trash', projectId: null } },
      { ids, action: { type: 'trash' }, organizationId: 'org_2' }
    ]) {
      expect(assetBatchReqSchema.safeParse(bad).success, JSON.stringify(bad).slice(0, 80)).toBe(false)
    }
  })

  it('P-4.1 validates saved views and resolves relative ranges against the clock', () => {
    expect(createSavedViewReqSchema.parse({ name: ' Launch ', filter: { types: ['video'], range: 'last7d' } })).toEqual(
      { name: 'Launch', filter: { types: ['video'], range: 'last7d' } }
    )
    for (const bad of [
      { name: '', filter: {} },
      { name: 'x'.repeat(61), filter: {} },
      { name: 'A', filter: { range: 'last5d' } },
      { name: 'A', filter: { types: [] } },
      { name: 'A', filter: { trashed: true } },
      { name: 'A' }
    ]) {
      expect(createSavedViewReqSchema.safeParse(bad).success, JSON.stringify(bad).slice(0, 80)).toBe(false)
    }
    expect(updateSavedViewReqSchema.safeParse({}).success).toBe(false)
    expect(updateSavedViewReqSchema.safeParse({ sortOrder: 2 }).success).toBe(true)

    const clock = new Date('2026-12-17T15:30:00.000Z')
    expect(savedViewRangeStart('today', clock).toISOString()).toBe('2026-12-17T00:00:00.000Z')
    expect(savedViewRangeStart('last7d', clock).toISOString()).toBe('2026-12-10T15:30:00.000Z')
    expect(savedViewRangeStart('last30d', clock).toISOString()).toBe('2026-11-17T15:30:00.000Z')
    expect(savedViewRangeStart('last90d', clock).toISOString()).toBe('2026-09-18T15:30:00.000Z')
  })

  it('C-1.1 accepts a request to download a web image only for plain web addresses', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    const url = 'https://images.example.com/harbor.jpg'
    expect(ingestImageReqSchema.parse({ id, url })).toEqual({ id, url })
    expect(
      ingestImageReqSchema.parse({
        id,
        url: 'HTTP://images.example.com/a.png',
        sourceUrl: 'https://example.com/gallery',
        sourceTitle: `  ${'t'.repeat(ASSET_SOURCE_TITLE_MAX_LENGTH + 5)} `
      })
    ).toEqual({
      id,
      url: 'HTTP://images.example.com/a.png',
      sourceUrl: 'https://example.com/gallery',
      sourceTitle: 't'.repeat(ASSET_SOURCE_TITLE_MAX_LENGTH)
    })
    for (const bad of [
      { url },
      { id: 'nope', url },
      { id, url: 'ftp://example.com/a.png' },
      { id, url: 'file:///etc/passwd' },
      { id, url: 'data:image/png;base64,AAAA' },
      { id, url: 'blob:https://example.com/1' },
      { id, url: 'javascript:alert(1)' },
      { id, url: '//example.com/a.png' },
      { id, url: `https://example.com/${'a'.repeat(INGEST_URL_MAX_LENGTH)}` },
      { id, url, sourceUrl: 'chrome://extensions' },
      { id, url, organizationId: 'org_2' },
      { id, url, userId: 'user_2' }
    ]) {
      expect(ingestImageReqSchema.safeParse(bad).success, JSON.stringify(bad).slice(0, 80)).toBe(false)
    }
    expect(JOB_TYPES).toContain('ingest.image')
    expect(jobQueueOf('ingest.image')).toBe('ingest')
    expect(ingestImageInputSchema.safeParse({ url, sourceUrl: null, sourceTitle: null }).success).toBe(true)
    expect(ingestImageInputSchema.safeParse({ url: 'ftp://x/a', sourceUrl: null, sourceTitle: null }).success).toBe(
      false
    )
    expect(ingestImageInputSchema.safeParse({ url }).success).toBe(false)
  })

  it('@m1.4 C-3.2 accepts a shared link only when it is a plain web address', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    const url = 'https://blog.example.com/posts/harbor'
    expect(ingestUrlReqSchema.parse({ id, url })).toEqual({ id, url })
    expect(
      ingestUrlReqSchema.parse({ id, url, sourceTitle: `  ${'t'.repeat(ASSET_SOURCE_TITLE_MAX_LENGTH + 5)} ` })
    ).toEqual({ id, url, sourceTitle: 't'.repeat(ASSET_SOURCE_TITLE_MAX_LENGTH) })
    for (const bad of [
      { url },
      { id: 'nope', url },
      { id, url: 'ftp://example.com/a' },
      { id, url: 'file:///etc/passwd' },
      { id, url: 'javascript:alert(1)' },
      { id, url: 'postfly://share' },
      { id, url: `https://example.com/${'a'.repeat(INGEST_URL_MAX_LENGTH)}` },
      { id, url, organizationId: 'org_2' },
      { id, url, userId: 'user_2' },
      { id, url, source: 'upload' }
    ]) {
      expect(ingestUrlReqSchema.safeParse(bad).success, JSON.stringify(bad).slice(0, 80)).toBe(false)
    }
    expect(JOB_TYPES).toContain('ingest.url')
    expect(jobQueueOf('ingest.url')).toBe('ingest')
    expect(ingestUrlInputSchema.parse({ url, sourceTitle: null })).toEqual({
      url,
      sourceTitle: null,
      projectId: null,
      tagIds: []
    })
    expect(ingestUrlInputSchema.safeParse({ url: 'ftp://x/a', sourceTitle: null }).success).toBe(false)
  })

  it('@m1.4 D5 describes finished jobs, notifications and the phones that are pushed to', () => {
    expect(jobFinishedPayloadSchema.safeParse({ jobId: JOB_ID, type: 'ingest.url', status: 'failed' }).success).toBe(
      true
    )
    // A job that is still going has not finished, whatever the message says.
    for (const status of ['queued', 'running', 'canceled']) {
      expect(jobFinishedPayloadSchema.safeParse({ jobId: JOB_ID, type: 'ingest.url', status }).success).toBe(false)
    }
    expect(NOTIFY_JOB_TYPES.every(type => (JOB_TYPES as readonly string[]).includes(type))).toBe(true)
    expect(NOTIFY_JOB_TYPES).not.toContain('media.extract-metadata')

    const token = 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]'
    expect(registerPushDeviceReqSchema.parse({ token: ` ${token} `, platform: 'android' })).toEqual({
      token,
      platform: 'android'
    })
    for (const bad of [
      { platform: 'ios' },
      { token: '', platform: 'ios' },
      { token, platform: 'web' },
      { token: 't'.repeat(513), platform: 'ios' },
      { token, platform: 'ios', locale: 'z' },
      { token, platform: 'ios', userId: 'user_2' }
    ]) {
      expect(registerPushDeviceReqSchema.safeParse(bad).success, JSON.stringify(bad).slice(0, 80)).toBe(false)
    }
    expect(removePushDeviceReqSchema.safeParse({ token, platform: 'ios' }).success).toBe(false)

    expect(markNotificationsReadReqSchema.parse({})).toEqual({})
    expect(markNotificationsReadReqSchema.safeParse({ ids: [] }).success).toBe(false)
    expect(markNotificationsReadReqSchema.safeParse({ ids: ['nope'] }).success).toBe(false)
    expect(markNotificationsReadReqSchema.safeParse({ ids: [JOB_ID], userId: 'user_2' }).success).toBe(false)

    expect(pushLocaleOf('zh-Hans-CN')).toBe('zh')
    expect(pushLocaleOf(' ZH_TW ')).toBe('zh')
    expect(pushLocaleOf('en-US')).toBe('en')
    expect(pushLocaleOf('ja-JP')).toBe('en')
    expect(pushLocaleOf(null)).toBe('en')
  })

  it('@m1.3 C-1.5 files a fetched image under a project and tags, and reads jobs queued before that', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    const projectId = '00000000-0000-4000-8000-0000000000a1'
    const tagId = '00000000-0000-4000-8000-0000000000b1'
    const url = 'https://images.example.com/a.png'
    expect(ingestImageReqSchema.parse({ id, url, projectId, tagIds: [tagId] })).toMatchObject({
      projectId,
      tagIds: [tagId]
    })
    expect(ingestImageReqSchema.safeParse({ id, url, projectId: null }).success).toBe(true)
    expect(ingestImageReqSchema.safeParse({ id, url, projectId: 'p1' }).success).toBe(false)
    expect(ingestImageReqSchema.safeParse({ id, url, tagIds: ['t1'] }).success).toBe(false)
    expect(
      ingestImageReqSchema.safeParse({ id, url, tagIds: Array.from({ length: INGEST_MAX_TAGS + 1 }, () => tagId) })
        .success
    ).toBe(false)

    expect(ingestImageInputSchema.parse({ url, sourceUrl: null, sourceTitle: null })).toMatchObject({
      projectId: null,
      tagIds: []
    })
    expect(
      ingestImageInputSchema.parse({ url, sourceUrl: null, sourceTitle: null, projectId, tagIds: [tagId] })
    ).toMatchObject({ projectId, tagIds: [tagId] })
  })
})
