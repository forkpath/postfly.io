import type { AssetDetail } from '@libs/asset-contract'

import { assetDetailRows } from '~/modules/product/asset-detail-screen'

// Only the rows are under test; the screen's visual and native modules are not loaded.
jest.mock('@libs/ui-native', () => ({ Icons: {} }))
jest.mock('@libs/i18n', () => ({ useTranslation: jest.fn() }))
jest.mock('expo-image', () => ({ Image: 'Image' }))
jest.mock('expo-router', () => ({ router: { navigate: jest.fn() } }))
jest.mock('~/lib/api', () => ({ api: {} }))
jest.mock('~/modules/common/layout/header', () => ({ BaseHeader: 'BaseHeader' }))
jest.mock('~/modules/common/styled', () => ({ ScrollView: 'ScrollView' }))
jest.mock('~/modules/product/product-provider', () => ({ useProduct: jest.fn() }))

const t = (key: string) => key

const asset: AssetDetail = {
  id: '0d9c1b1e-7f43-4f0e-9a39-0d4e6f1a2b3c',
  type: 'image',
  title: 'Launch poster',
  projectId: '6f1d1f0e-4c0f-4d55-9a53-3b0c7b3f9a01',
  source: 'extension',
  sourceUrl: 'https://example.com/post',
  sourceTitle: 'A post',
  status: 'ready',
  mime: 'image/png',
  sizeBytes: 2_621_440,
  durationMs: null,
  width: 1920,
  height: 1080,
  tagIds: [],
  duplicateOfId: null,
  thumbnailUrl: null,
  deletedAt: null,
  createdBy: 'user-1',
  createdAt: '2026-12-19T08:00:00.000Z',
  updatedAt: '2026-12-19T08:00:00.000Z',
  versions: []
}

describe('@m1.4 asset detail rows on the phone', () => {
  it('shows format with resolution, size, when it was added, where it came from, its project and tags', () => {
    const rows = assetDetailRows(asset, { project: 'Talks', tags: ['draft', 'final'] }, t, 'en-US')

    expect(rows.map(row => row.key)).toEqual(['format', 'size', 'added', 'source', 'project', 'tags'])
    expect(rows[0]?.value).toBe('library.type.image · image/png · 1920×1080')
    expect(rows[1]?.value).toBe('2.5 MB')
    expect(rows[2]?.value).toContain('2026')
    expect(rows[3]?.value).toBe('library.source.extension')
    expect(rows[4]?.value).toBe('Talks')
    expect(rows[5]?.value).toBe('draft, final')
  })

  it('says "no project", leaves the tags row out when there are none, and does not repeat the size as the format', () => {
    const text = { ...asset, type: 'doc' as const, mime: 'text/markdown', width: null, height: null, projectId: null }
    const rows = assetDetailRows(text, { project: null, tags: [] }, t, 'en-US')

    expect(rows.map(row => row.key)).toEqual(['format', 'size', 'added', 'source', 'project'])
    expect(rows[0]?.value).toBe('library.type.doc · text/markdown')
    expect(rows[4]?.value).toBe('library.project.none')
  })
})
