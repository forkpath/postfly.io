import { describe, expect, it } from 'vitest'

import { Asset, titleFromFilename } from './asset.entity'
import { ContentName } from './content-name.vo'
import { ContentError } from './content.error'
import { Job } from './job.entity'
import { Project, Tag } from './project.entity'

const now = new Date('2026-12-15T08:00:00.000Z')
const later = new Date('2026-12-15T09:00:00.000Z')
const ids = {
  asset: '11111111-1111-4111-8111-111111111111',
  version: '22222222-2222-4222-8222-222222222222',
  job: '33333333-3333-4333-8333-333333333333',
  project: '44444444-4444-4444-8444-444444444444',
  tag: '55555555-5555-4555-8555-555555555555'
}

function reason(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    if (error instanceof ContentError) return `${error.code}:${error.reason}`
    throw error
  }
  throw new Error('Expected a ContentError')
}

function upload(overrides: Partial<Parameters<typeof Asset.fromUpload>[0]> = {}) {
  return Asset.fromUpload({
    id: ids.asset,
    versionId: ids.version,
    organizationId: 'org-1',
    userId: 'user-1',
    title: '  Launch   teaser ',
    mime: 'video/mp4',
    sizeBytes: 1024,
    storageKey: 'org/org-1/asset/a/v/teaser.mp4',
    projectId: null,
    tagIds: [ids.tag, ids.tag],
    source: 'upload',
    sourceUrl: null,
    sourceTitle: null,
    now,
    ...overrides
  })
}

describe('content names', () => {
  it('collapses whitespace and enforces the length bound', () => {
    expect(ContentName.create('  a \n b  ', 10).value).toBe('a b')
    expect(reason(() => ContentName.create('   ', 10))).toBe('invalid:invalid_name')
    expect(reason(() => ContentName.create('x'.repeat(11), 10))).toBe('invalid:invalid_name')
    expect(reason(() => ContentName.create(5 as unknown as string, 10))).toBe('invalid:invalid_name')
  })

  it('derives a title from a file name', () => {
    expect(titleFromFilename('holiday.final.mp4')).toBe('holiday.final')
    expect(titleFromFilename('.env')).toBe('.env')
    expect(titleFromFilename('x'.repeat(300) + '.png')).toHaveLength(200)
  })
})

describe('Asset', () => {
  it('turns a finished upload into a processing asset with an immutable original version', () => {
    const { asset, original } = upload()
    expect(asset.snapshot()).toMatchObject({
      id: ids.asset,
      type: 'video',
      title: 'Launch teaser',
      status: 'processing',
      tagIds: [ids.tag],
      durationMs: null,
      createdAt: now
    })
    expect(original).toMatchObject({ id: ids.version, assetId: ids.asset, kind: 'original', sizeBytes: 1024 })
  })

  it('rejects unsupported media and impossible sizes', () => {
    expect(reason(() => upload({ mime: 'application/zip' }))).toBe('invalid:unsupported_media_type')
    expect(reason(() => upload({ sizeBytes: 0 }))).toBe('invalid:invalid_size')
    expect(reason(() => upload({ sizeBytes: 1.5 }))).toBe('invalid:invalid_size')
  })

  it('revises title, project and tags without touching anything else', () => {
    const asset = upload().asset
    const revised = asset.revise({ title: ' New ', projectId: ids.project, tagIds: [] }, later).snapshot()
    expect(revised).toMatchObject({
      title: 'New',
      projectId: ids.project,
      tagIds: [],
      updatedAt: later,
      createdAt: now
    })
    expect(asset.revise({ projectId: null }, later).snapshot()).toMatchObject({
      title: 'Launch teaser',
      projectId: null
    })
    expect(reason(() => asset.revise({}, later))).toBe('invalid:no_changes')
    expect(asset.snapshot().title).toBe('Launch teaser')
  })

  it('@m1.1 is frozen while it sits in the trash', () => {
    const trashed = Asset.restore({ ...upload().asset.snapshot(), deletedAt: later })
    expect(reason(() => trashed.revise({ title: 'Late' }, later))).toBe('conflict:asset_in_trash')
    expect(upload().asset.snapshot().deletedAt).toBeNull()
  })

  it('never shares its tag list with callers', () => {
    const asset = upload().asset
    asset.snapshot().tagIds.push('leak')
    expect(Asset.restore(asset.snapshot()).snapshot().tagIds).toEqual([ids.tag])
  })
})

describe('Job', () => {
  const queued = () =>
    Job.queue({
      id: ids.job,
      organizationId: 'org-1',
      userId: 'user-1',
      type: 'media.extract-metadata',
      assetId: ids.asset,
      now
    })

  it('runs through queued, running and succeeded', () => {
    const running = queued().start(later)
    expect(running.snapshot()).toMatchObject({ status: 'running', attempts: 1, startedAt: later, progress: 0 })
    const advanced = running.advance(40, later).advance(10, later)
    expect(advanced.snapshot().progress).toBe(40)
    expect(advanced.succeed(later).snapshot()).toMatchObject({ status: 'succeeded', progress: 100, finishedAt: later })
  })

  it('keeps the error of a failed attempt and clears it on retry', () => {
    const failed = queued().start(now).fail({ code: 'ffprobe_failed', message: 'bad file' }, later)
    expect(failed.snapshot()).toMatchObject({ status: 'failed', error: { code: 'ffprobe_failed' }, finishedAt: later })
    const retried = failed.retry(later).start(later)
    expect(retried.snapshot()).toMatchObject({ status: 'running', attempts: 2, error: null, finishedAt: null })
  })

  it('refuses illegal transitions and progress', () => {
    expect(reason(() => queued().succeed(later))).toBe('conflict:job_queued_to_succeeded')
    expect(reason(() => queued().advance(10, later))).toBe('conflict:job_not_running')
    expect(reason(() => queued().start(now).advance(101, later))).toBe('invalid:invalid_progress')
    expect(reason(() => queued().start(now).succeed(later).start(later))).toBe('conflict:job_succeeded_to_running')
    expect(Job.restore(queued().snapshot()).snapshot().status).toBe('queued')
  })
})

describe('Project and Tag', () => {
  it('normalises names and colours', () => {
    const project = Project.create({
      id: ids.project,
      organizationId: 'org-1',
      userId: 'user-1',
      name: '  Spring  launch ',
      color: '#56673a',
      now
    })
    expect(project.snapshot()).toMatchObject({ name: 'Spring launch', color: '#56673A', sortOrder: 0 })
    expect(project.revise({ color: null, sortOrder: 3 }, later).snapshot()).toMatchObject({
      color: null,
      sortOrder: 3,
      updatedAt: later
    })
    expect(reason(() => project.revise({}, later))).toBe('invalid:no_changes')
    expect(reason(() => project.revise({ sortOrder: 1.5 }, later))).toBe('invalid:invalid_sort_order')
    expect(reason(() => project.revise({ color: 'green' }, later))).toBe('invalid:invalid_color')
  })

  it('applies the same rules to tags', () => {
    const tag = Tag.create({ id: ids.tag, organizationId: 'org-1', userId: 'user-1', name: ' b-roll ', now })
    expect(tag.snapshot()).toMatchObject({ name: 'b-roll', color: null })
    expect(tag.revise({ name: 'B roll' }).snapshot().name).toBe('B roll')
    expect(reason(() => tag.revise({}))).toBe('invalid:no_changes')
    expect(reason(() => Tag.create({ id: ids.tag, organizationId: 'o', userId: 'u', name: 'x'.repeat(41), now }))).toBe(
      'invalid:invalid_name'
    )
  })
})
