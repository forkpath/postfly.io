import type { UploadItem } from '@libs/api-client'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DropZone, UploadDialog, UploadMenu, UploadTray } from './upload-ui'
import { droppedFiles, isSystemFile, pickedFolderFiles, uploadMime, UploadsProvider } from './uploads'

const queue = vi.hoisted(() => ({
  items: [] as unknown[],
  start: vi.fn(),
  retry: vi.fn(),
  dismiss: vi.fn(),
  clearFinished: vi.fn()
}))

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  })
}))
vi.mock('@libs/api-client', async importOriginal => ({
  ...(await importOriginal<typeof import('@libs/api-client')>()),
  useApiClient: () => ({}),
  useUploadQueue: () => ({ ...queue, active: 0 })
}))
const createDoc = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }))
vi.mock('./doc/studio-page', () => ({ useCreateDoc: () => createDoc }))
vi.mock('./library/use-library', () => ({
  useLibraryReferences: () => ({
    projects: [{ id: 'project-1', name: 'Coastline' }],
    tags: [
      { id: 'tag-1', name: 'hero' },
      { id: 'tag-2', name: 'draft' }
    ],
    views: [],
    ready: true
  })
}))

const file = (name: string, type = 'image/png', size = 4, path?: string) => {
  const made = new File([new Uint8Array(size)], name, { type })
  if (path) Object.defineProperty(made, 'webkitRelativePath', { value: path })
  return made
}
const item = (key: string, state: UploadItem['state'], extra: Partial<UploadItem> = {}): UploadItem => ({
  key,
  name: `${key}.png`,
  state,
  percent: 0,
  ...extra
})

interface FakeEntry {
  isFile: boolean
  isDirectory: boolean
  name: string
  file?: (resolve: (file: File) => void) => void
  createReader?: () => { readEntries(resolve: (entries: FakeEntry[]) => void): void }
}
const fileEntry = (name: string): FakeEntry => ({
  isFile: true,
  isDirectory: false,
  name,
  file: resolve => resolve(file(name))
})
/** 和浏览器一样，readEntries 一次只给 batch 个，读完后给空数组。 */
const dirEntry = (name: string, children: FakeEntry[], batch = 2): FakeEntry => ({
  isFile: false,
  isDirectory: true,
  name,
  createReader: () => {
    let offset = 0
    return {
      readEntries: resolve => {
        const next = children.slice(offset, offset + batch)
        offset += batch
        resolve(next)
      }
    }
  }
})
const transfer = (files: File[], entries: Array<FakeEntry | null>) =>
  ({
    files,
    items: entries.map(entry => ({ kind: 'file', webkitGetAsEntry: () => entry })),
    types: ['Files']
  }) as unknown as DataTransfer

function renderUploads() {
  return render(
    <UploadsProvider organizationId="org-1">
      <DropZone>
        <UploadMenu />
      </DropZone>
      <UploadDialog />
      <UploadTray />
    </UploadsProvider>
  )
}
const started = () =>
  queue.start.mock.calls.map(([candidates, destination]) => ({
    names: (candidates as Array<{ name: string }>).map(candidate => candidate.name),
    destination
  }))
const pick = (testId: string, files: File[]) => fireEvent.change(screen.getByTestId(testId), { target: { files } })

beforeEach(() => {
  queue.items = []
  queue.start.mockReset()
  queue.retry.mockReset()
  queue.dismiss.mockReset()
})
afterEach(cleanup)

describe('@m1.1 P-2.2 upload helpers', () => {
  it('fills in the type browsers leave out for Markdown and text', () => {
    expect(uploadMime({ name: 'Notes.MD', type: '' })).toBe('text/markdown')
    expect(uploadMime({ name: 'a.markdown', type: '' })).toBe('text/markdown')
    expect(uploadMime({ name: 'a.txt', type: '' })).toBe('text/plain')
    expect(uploadMime({ name: 'a.png', type: 'image/png' })).toBe('image/png')
    expect(uploadMime({ name: 'a.bin', type: '' })).toBe('')
  })

  it('knows the files an operating system drops into folders', () => {
    expect(['.DS_Store', '.gitignore', 'Thumbs.db', 'desktop.ini'].map(isSystemFile)).toEqual([true, true, true, true])
    expect(isSystemFile('cover.png')).toBe(false)
  })

  it('leaves system files and hidden folders out of a picked folder, and stops at the limit', () => {
    const picked = [
      file('a.png', 'image/png', 4, 'trip/a.png'),
      file('.DS_Store', '', 4, 'trip/.DS_Store'),
      file('b.png', 'image/png', 4, 'trip/day1/b.png'),
      file('c.png', 'image/png', 4, 'trip/.cache/c.png'),
      file('d.png', 'image/png', 4, 'trip/day2/d.png')
    ]
    expect(pickedFolderFiles(picked).map(f => f.name)).toEqual(['a.png', 'b.png', 'd.png'])
    expect(pickedFolderFiles(picked, 2).map(f => f.name)).toEqual(['a.png', 'b.png'])
  })

  it('takes dropped files as they are when no folder is among them', async () => {
    const files = [file('.env.png'), file('b.png')]
    const dropped = await droppedFiles(transfer(files, [fileEntry('.env.png'), fileEntry('b.png')]))
    expect(dropped).toEqual(files)
    expect(await droppedFiles(transfer(files, [null, null]), 1)).toEqual([files[0]])
  })

  it('walks dropped folders to the bottom, in name order, without system files', async () => {
    const tree = dirEntry('trip', [
      fileEntry('z.png'),
      fileEntry('.DS_Store'),
      dirEntry('day1', [fileEntry('b.png'), fileEntry('a.png'), fileEntry('c.png')]),
      dirEntry('.git', [fileEntry('config.png')]),
      fileEntry('Thumbs.db')
    ])
    const dropped = await droppedFiles(transfer([], [tree, fileEntry('loose.png')]))
    // 每批 readEntries 内按名字排序；批次之间保持浏览器给的顺序。
    expect(dropped.map(f => f.name)).toEqual(['z.png', 'a.png', 'b.png', 'c.png', 'loose.png'])
    expect((await droppedFiles(transfer([], [tree, fileEntry('loose.png')]), 2)).map(f => f.name)).toEqual([
      'z.png',
      'a.png'
    ])
  })
})

describe('@m1.2 P-2.4 New menu', () => {
  it('starts a new document from the New menu', async () => {
    renderUploads()
    fireEvent.keyDown(screen.getByRole('button', { name: 'product:topbar.new' }), { key: 'ArrowDown' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'product:studio.document' }))
    expect(createDoc.mutate).toHaveBeenCalledWith({})
  })
})

describe('@m1.1 P-2.2 adding files', () => {
  it('uploads a single picked file straight away, without asking where it goes', () => {
    renderUploads()
    pick('product-upload-input', [file('one.png')])
    expect(started()).toEqual([{ names: ['one.png'], destination: undefined }])
    expect(screen.queryByTestId('upload-dialog')).toBeNull()
  })

  it('asks for a project and tags before uploading several files, and sends the choice with them', async () => {
    renderUploads()
    pick('product-upload-input', [file('a.png'), file('b.mp4', 'video/mp4'), file('c.exe', 'application/x-msdownload')])

    const dialog = await screen.findByTestId('upload-dialog')
    expect(queue.start).not.toHaveBeenCalled()
    expect(within(dialog).getByText('product:upload.title {"count":2}')).toBeTruthy()
    expect(within(dialog).getByRole('alert').textContent).toBe('product:upload.rejected {"count":1}')

    const hero = within(dialog).getByRole('button', { name: 'hero' })
    const draft = within(dialog).getByRole('button', { name: 'draft' })
    fireEvent.click(hero)
    fireEvent.click(draft)
    fireEvent.click(draft)
    expect(hero.getAttribute('aria-pressed')).toBe('true')
    expect(draft.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(within(dialog).getByRole('button', { name: 'product:upload.confirm {"count":2}' }))
    expect(started()).toEqual([{ names: ['a.png', 'b.mp4'], destination: { projectId: null, tagIds: ['tag-1'] } }])
    await waitFor(() => expect(screen.queryByTestId('upload-dialog')).toBeNull())
  })

  it('starts each batch from no project and no tags', async () => {
    renderUploads()
    pick('product-upload-input', [file('a.png'), file('b.png')])
    fireEvent.click(within(await screen.findByTestId('upload-dialog')).getByRole('button', { name: 'hero' }))
    fireEvent.click(screen.getByRole('button', { name: 'product:upload.confirm {"count":2}' }))
    await waitFor(() => expect(screen.queryByTestId('upload-dialog')).toBeNull())

    pick('product-upload-input', [file('c.png'), file('d.png')])
    const dialog = await screen.findByTestId('upload-dialog')
    expect(within(dialog).getByRole('button', { name: 'hero' }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(within(dialog).getByRole('button', { name: 'product:upload.confirm {"count":2}' }))
    expect(started()[1]).toEqual({ names: ['c.png', 'd.png'], destination: { projectId: null, tagIds: [] } })
  })

  it('uploads nothing when the batch is cancelled, or when none of it can be added', async () => {
    renderUploads()
    pick('product-upload-input', [file('a.png'), file('b.png')])
    fireEvent.click(
      within(await screen.findByTestId('upload-dialog')).getByRole('button', { name: 'product:upload.cancel' })
    )
    await waitFor(() => expect(screen.queryByTestId('upload-dialog')).toBeNull())

    pick('product-upload-input', [file('a.exe', 'application/x-msdownload'), file('b.exe', 'application/x-msdownload')])
    const dialog = await screen.findByTestId('upload-dialog')
    const confirm = within(dialog).getByRole('button', { name: 'product:upload.confirm {"count":0}' })
    expect((confirm as HTMLButtonElement).disabled).toBe(true)
    expect(queue.start).not.toHaveBeenCalled()
  })

  it('takes a whole picked folder, minus what the system put there', async () => {
    renderUploads()
    pick('product-upload-folder-input', [
      file('a.png', 'image/png', 4, 'trip/a.png'),
      file('.DS_Store', '', 4, 'trip/.DS_Store'),
      file('b.png', 'image/png', 4, 'trip/day1/b.png')
    ])
    const dialog = await screen.findByTestId('upload-dialog')
    expect(within(dialog).getByText('product:upload.title {"count":2}')).toBeTruthy()
    expect(within(dialog).queryByRole('alert')).toBeNull()
  })

  it('shows where to drop while files are dragged over, and takes a dropped folder', async () => {
    const { container } = renderUploads()
    const zone = container.firstElementChild as HTMLElement
    const tree = dirEntry('trip', [fileEntry('a.png'), fileEntry('b.png')])

    fireEvent.dragEnter(zone, { dataTransfer: { types: ['text/plain'] } })
    expect(screen.queryByText('product:library.dropHint')).toBeNull()
    fireEvent.dragEnter(zone, { dataTransfer: transfer([], [tree]) })
    expect(screen.getByText('product:library.dropHint')).toBeTruthy()

    await act(async () => {
      fireEvent.drop(zone, { dataTransfer: transfer([], [tree]) })
    })
    expect(screen.queryByText('product:library.dropHint')).toBeNull()
    const dialog = await screen.findByTestId('upload-dialog')
    expect(within(dialog).getByText('product:upload.title {"count":2}')).toBeTruthy()
  })
})

describe('@m1.1 P-2.2 UploadTray', () => {
  it('stays away when nothing is left to show', () => {
    queue.items = [item('done', 'done', { percent: 100 })]
    renderUploads()
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('shows what each file is doing and how far the batch is', () => {
    queue.items = [
      item('a', 'done', { percent: 100 }),
      item('b', 'uploading', { percent: 40 }),
      item('c', 'waiting', { percent: 70 }),
      item('d', 'queued'),
      item('e', 'failed', { percent: 20 }),
      item('f', 'rejected', { rejection: 'tooLarge' }),
      item('g', 'rejected', { rejection: 'unsupported' })
    ]
    renderUploads()
    const tray = screen.getByRole('region', { name: 'product:topbar.activity' })
    expect(within(tray).getByTestId('upload-summary').textContent).toBe(
      'product:library.uploadSummary {"done":1,"total":7}'
    )
    expect(Array.from(tray.querySelectorAll('li'), row => row.getAttribute('data-state'))).toEqual([
      'uploading',
      'waiting',
      'queued',
      'failed',
      'rejected',
      'rejected'
    ])
    expect(within(tray).getByText('product:library.uploading {"name":"b.png"}')).toBeTruthy()
    expect(within(tray).getByText('product:library.uploadWaiting {"name":"c.png"}')).toBeTruthy()
    expect(within(tray).getByText('product:library.uploadQueued {"name":"d.png"}')).toBeTruthy()
    expect(within(tray).getByText('product:library.uploadProgress {"percent":40}')).toBeTruthy()
    expect(within(tray).getByText('product:library.uploadProgress {"percent":70}')).toBeTruthy()
    expect(within(tray).getAllByRole('progressbar')).toHaveLength(2)
    expect(
      within(tray)
        .getAllByRole('alert')
        .map(alert => alert.textContent)
    ).toEqual([
      'product:library.uploadFailed {"name":"e.png"}',
      'product:library.uploadTooLarge {"name":"f.png"}',
      'product:library.uploadUnsupported {"name":"g.png"}'
    ])
  })

  it('resumes a failed file and cancels or dismisses a row', () => {
    queue.items = [item('b', 'uploading', { percent: 40 }), item('e', 'failed', { percent: 20 })]
    renderUploads()
    fireEvent.click(screen.getByRole('button', { name: 'product:library.uploadRetry' }))
    expect(queue.retry).toHaveBeenCalledWith('e')
    fireEvent.click(screen.getByRole('button', { name: 'product:library.uploadCancel {"name":"b.png"}' }))
    fireEvent.click(screen.getByRole('button', { name: 'product:library.uploadDismiss {"name":"e.png"}' }))
    expect(queue.dismiss.mock.calls).toEqual([['b'], ['e']])
  })

  it('leaves the summary out for a single file', () => {
    queue.items = [item('b', 'uploading', { percent: 40 })]
    renderUploads()
    expect(screen.queryByTestId('upload-summary')).toBeNull()
  })
})
