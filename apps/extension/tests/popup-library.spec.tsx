import type { Asset, Project, Tag } from '@libs/asset-contract'

import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TARGET_MAX_TAGS } from '~/lib/capture/target'
import { assetHref, POPUP_RECENT_LIMIT, PopupLibraryContent } from '~/modules/capture/popup-library'

// The icons are SVG assets that only the extension build turns into components.
vi.mock('@libs/ui-web', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/ui-web')>()),
  Icons: { Logo: () => null, LayoutGrid: () => null }
}))

// Texts are checked against the real translations in the e2e run; here the key and its values are enough.
vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key),
    i18n: { language: 'en' }
  })
}))

const webUrl = 'https://app.example.test'
const at = '2026-12-01T12:00:00.000Z'
const project = (id: string, name: string): Project => ({
  id,
  name,
  color: null,
  sortOrder: 0,
  createdAt: at,
  updatedAt: at
})
const tag = (id: string, name: string): Tag => ({ id, name, color: null, createdAt: at })
const asset = (id: string, overrides: Partial<Asset> = {}): Asset => ({
  id,
  type: 'image',
  title: `Item ${id}`,
  projectId: null,
  source: 'extension',
  sourceUrl: null,
  sourceTitle: null,
  status: 'ready',
  mime: 'image/png',
  sizeBytes: 1,
  durationMs: null,
  width: null,
  height: null,
  tagIds: [],
  duplicateOfId: null,
  thumbnailUrl: null,
  deletedAt: null,
  createdBy: 'user-1',
  createdAt: at,
  updatedAt: at,
  ...overrides
})
const projects = [project('p1', 'Trips'), project('p2', 'Moodboard')]
const tags = [tag('t1', 'coast'), tag('t2', 'later')]
const unfiled = { projectId: null, tagIds: [] }

describe('@m1.3 C-1.5 popup: where captures go', () => {
  it('offers "No project" and every project, shows the remembered one and reports a new choice', () => {
    const onProject = vi.fn()
    render(
      <PopupLibraryContent
        webUrl={webUrl}
        projects={projects}
        tags={tags}
        filing={{ projectId: 'p2', tagIds: [] }}
        recent={[]}
        onProject={onProject}
      />
    )
    const select = screen.getByTestId<HTMLSelectElement>('popup-project')
    expect(select.value).toBe('p2')
    expect([...select.options].map(option => option.textContent)).toEqual([
      'extension.target.noProject',
      'Trips',
      'Moodboard'
    ])

    fireEvent.change(select, { target: { value: 'p1' } })
    fireEvent.change(select, { target: { value: '' } })
    expect(onProject.mock.calls).toEqual([['p1'], [null]])
  })

  it('marks the chosen tags and toggles one on a click', () => {
    const onToggleTag = vi.fn()
    render(
      <PopupLibraryContent
        webUrl={webUrl}
        projects={projects}
        tags={tags}
        filing={{ projectId: null, tagIds: ['t1'] }}
        recent={[]}
        onToggleTag={onToggleTag}
      />
    )
    expect(screen.getByRole('button', { name: 'coast' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'later' }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: 'later' }))
    expect(onToggleTag).toHaveBeenCalledWith('t2')
  })

  it('creates a tag from a trimmed name, clears the field, and ignores an empty one', () => {
    const onCreateTag = vi.fn()
    render(
      <PopupLibraryContent
        webUrl={webUrl}
        projects={projects}
        tags={[]}
        filing={unfiled}
        recent={[]}
        onCreateTag={onCreateTag}
      />
    )
    expect(screen.getByText('extension.target.noTags')).toBeTruthy()
    const field = screen.getByTestId<HTMLInputElement>('popup-new-tag')
    const add = screen.getByTestId<HTMLButtonElement>('popup-add-tag')
    expect(add.disabled).toBe(true)
    fireEvent.change(field, { target: { value: '   ' } })
    expect(add.disabled).toBe(true)

    fireEvent.change(field, { target: { value: '  Reference ' } })
    fireEvent.click(add)
    expect(onCreateTag).toHaveBeenCalledWith('Reference')
    expect(field.value).toBe('')
  })

  it('stops adding tags at the limit but still lets one be taken off', () => {
    const many = Array.from({ length: TARGET_MAX_TAGS + 1 }, (_, index) => tag(`t${index}`, `tag ${index}`))
    render(
      <PopupLibraryContent
        webUrl={webUrl}
        projects={projects}
        tags={many}
        filing={{ projectId: null, tagIds: many.slice(0, TARGET_MAX_TAGS).map(item => item.id) }}
        recent={[]}
      />
    )
    expect(screen.getByRole<HTMLButtonElement>('button', { name: `tag ${TARGET_MAX_TAGS}` }).disabled).toBe(true)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'tag 0' }).disabled).toBe(false)
    fireEvent.change(screen.getByTestId('popup-new-tag'), { target: { value: 'More' } })
    expect(screen.getByTestId<HTMLButtonElement>('popup-add-tag').disabled).toBe(true)
  })

  it('shows a placeholder while loading and says so when projects or a new tag fail', () => {
    const { rerender } = render(
      <PopupLibraryContent webUrl={webUrl} projects={null} tags={null} filing={unfiled} recent={null} />
    )
    expect(screen.getByTestId('popup-target-loading')).toBeTruthy()
    expect(screen.getByTestId('popup-recent-loading')).toBeTruthy()
    expect(screen.queryByTestId('popup-project')).toBeNull()

    rerender(
      <PopupLibraryContent
        webUrl={webUrl}
        projects={null}
        tags={null}
        referencesFailed
        filing={unfiled}
        recent={null}
        recentFailed
      />
    )
    expect(screen.getByTestId('popup-target-problem').getAttribute('role')).toBe('alert')
    expect(screen.getByTestId('popup-recent-problem').getAttribute('role')).toBe('alert')

    rerender(
      <PopupLibraryContent webUrl={webUrl} projects={projects} tags={tags} filing={unfiled} recent={[]} tagFailed />
    )
    expect(screen.getByTestId('popup-tag-problem').textContent).toBe('extension.target.tagProblem')
  })
})

describe('@m1.3 C-1.5 M1.3-A6 popup: recent saves', () => {
  it('lists the items in the order given, each opening on the web', () => {
    const recent = [
      asset('a1', { title: 'Coast', thumbnailUrl: 'https://cdn.example.test/a1.webp' }),
      asset('a2', { title: 'Field notes', type: 'doc', mime: 'application/vnd.postfly.doc' }),
      asset('a3', { title: 'Clip', status: 'processing' }),
      asset('a4', { title: 'Broken', status: 'failed' })
    ]
    render(<PopupLibraryContent webUrl={webUrl} projects={projects} tags={tags} filing={unfiled} recent={recent} />)

    const items = within(screen.getByTestId('popup-recent')).getAllByRole('listitem')
    expect(items.map(item => within(item).getByRole('link').getAttribute('aria-label'))).toEqual([
      'extension.recent.open {"title":"Coast"}',
      'extension.recent.open {"title":"Field notes"}',
      'extension.recent.open {"title":"Clip"}',
      'extension.recent.open {"title":"Broken"}'
    ])
    const links = items.map(item => within(item).getByRole('link'))
    expect(links.map(link => link.getAttribute('href'))).toEqual([
      `${webUrl}/library?asset=a1`,
      `${webUrl}/studio/a2`,
      `${webUrl}/library?asset=a3`,
      `${webUrl}/library?asset=a4`
    ])
    expect(links.every(link => link.getAttribute('target') === '_blank')).toBe(true)
    expect(items[0]?.querySelector('img')?.getAttribute('src')).toBe('https://cdn.example.test/a1.webp')
    expect(items[1]?.textContent).toContain('library.type.doc')
    expect(items[2]?.textContent).toContain('extension.recent.processing')
    expect(items[3]?.textContent).toContain('extension.recent.failed')
    expect(screen.queryByTestId('popup-recent-empty')).toBeNull()
  })

  it('shows the empty state, the way to the library, and how many captures wait', () => {
    const { rerender } = render(
      <PopupLibraryContent webUrl={webUrl} projects={projects} tags={tags} filing={unfiled} recent={[]} />
    )
    expect(screen.getByTestId('popup-recent-empty')).toBeTruthy()
    expect(screen.getByTestId('popup-open-library').getAttribute('href')).toBe(`${webUrl}/library`)
    expect(screen.queryByTestId('popup-waiting')).toBeNull()

    rerender(
      <PopupLibraryContent webUrl={webUrl} projects={projects} tags={tags} filing={unfiled} recent={[]} waiting={3} />
    )
    expect(screen.getByTestId('popup-waiting').textContent).toBe('extension.recent.waiting {"count":3}')
  })

  it('asks for ten and opens documents in the editor', () => {
    expect(POPUP_RECENT_LIMIT).toBe(10)
    expect(assetHref(webUrl, { id: 'x', type: 'doc' })).toBe(`${webUrl}/studio/x`)
    expect(assetHref(webUrl, { id: 'x', type: 'video' })).toBe(`${webUrl}/library?asset=x`)
  })
})
