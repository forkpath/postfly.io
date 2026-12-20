import type { ReactElement } from 'react'
import type { Asset, AssetDetail, Doc } from '@libs/asset-contract'
import type { DocEditorReport, DocTokenAnswer } from '~/modules/product/doc/doc-editor-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { act, render, screen, userEvent, waitFor } from '@testing-library/react-native'

import { AssetDetailScreen } from '~/modules/product/asset-detail-screen'
import { AssetRow } from '~/modules/product/asset-row'
import { docStatus } from '~/modules/product/doc/doc-editor-contract'
import { collabEndpoint, DocScreen, statusOf } from '~/modules/product/doc/doc-screen'

const mockDoc = jest.fn()
const mockToken = jest.fn()
const mockAsset = jest.fn()
const mockNavigate = jest.fn()
const mockBack = jest.fn()
const mockReplace = jest.fn()
let mockCanGoBack = true
let mockEditor: {
  endpoint: string
  documentName: string
  userId: string
  labels: Record<string, string>
  colors: Record<string, string>
  fetchToken: () => Promise<DocTokenAnswer>
  onReport: (report: DocEditorReport) => Promise<void>
} | null = null

// Boundaries: the server (through the API client), navigation, the signed-in session and the web
// view that holds the editor. The page around the editor is real.
jest.mock('@libs/api-client', () => ({
  docQueries: {
    doc: (_api: unknown, params: { organizationId: string; id: string }) => ({
      queryKey: ['doc', params.organizationId, params.id],
      queryFn: () => mockDoc(params)
    })
  },
  docRequests: { collabToken: (_api: unknown, params: unknown) => mockToken(params) },
  contentQueries: {
    asset: (_api: unknown, params: { id: string }) => ({
      queryKey: ['asset', params.id],
      queryFn: () => mockAsset(params)
    }),
    projects: () => ({ queryKey: ['projects'], queryFn: () => ({ items: [] }) }),
    tags: () => ({ queryKey: ['tags'], queryFn: () => ({ items: [] }) })
  },
  contentRequests: {}
}))
jest.mock('@libs/common', () => ({ logger: { error: jest.fn() } }))
jest.mock('~/modules/common/styled', () => ({
  ScrollView: jest.requireActual<typeof import('react-native')>('react-native').ScrollView
}))
jest.mock('~/modules/product/doc/doc-editor-dom', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return {
    __esModule: true,
    default: (props: NonNullable<typeof mockEditor>) => {
      mockEditor = props
      return <Native.View testID="doc-editor" />
    }
  }
})
jest.mock('expo-router', () => ({
  router: {
    navigate: (path: string) => mockNavigate(path),
    back: () => mockBack(),
    replace: (path: string) => mockReplace(path),
    canGoBack: () => mockCanGoBack
  }
}))
jest.mock('expo-image', () => ({ Image: () => null }))
jest.mock('uniwind', () => ({
  useCSSVariable: (names: string[]) => names.map(name => (name === '--primary' ? '#123456' : undefined))
}))
jest.mock('@libs/ui-native', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  const Nothing = () => null
  return {
    Button: Native.Pressable,
    Text: Native.Text,
    Skeleton: Nothing,
    Icons: new Proxy({}, { get: () => Nothing })
  }
})
jest.mock('@libs/i18n', () => {
  const t = (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  return { useTranslation: () => ({ t, i18n: { language: 'en' } }) }
})
jest.mock('~/lib/api', () => ({ api: { name: 'api' } }))
jest.mock('~/lib/api/base-url', () => ({ getBaseUrl: () => 'https://app.example.test' }))
jest.mock('~/lib/auth', () => ({ authClient: { useSession: () => ({ data: { user: { id: 'user-1' } } }) } }))
jest.mock('~/modules/common/layout/header', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return {
    BaseHeader: ({ onBack, title }: { onBack: () => void; title: string }) => (
      <Native.Pressable testID="navigation-back" onPress={onBack}>
        <Native.Text testID="header-title">{title}</Native.Text>
      </Native.Pressable>
    )
  }
})
jest.mock('~/modules/product/product-provider', () => ({ useProduct: () => ({ organizationId: 'org-1' }) }))

const DOC_ID = '00000000-0000-4000-8000-000000000001'
const now = '2026-12-20T03:00:00.000Z'
const doc = (overrides: Partial<Doc> = {}): Doc => ({
  id: DOC_ID,
  title: 'Studio notes',
  projectId: null,
  workspaceRole: 'editor',
  role: 'owner',
  wordCount: 5,
  contentUpdatedAt: now,
  deletedAt: null,
  members: [],
  createdAt: now,
  updatedAt: now,
  ...overrides
})
const report = (overrides: Partial<DocEditorReport> = {}): DocEditorReport => ({
  connection: 'online',
  synced: true,
  localReady: true,
  pendingChanges: false,
  canEdit: true,
  denied: null,
  ...overrides
})

const opened: Array<{ client: QueryClient; unmount: () => unknown }> = []

async function show(element: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } })
  const { unmount } = await render(<QueryClientProvider client={client}>{element}</QueryClientProvider>)
  opened.push({ client, unmount })
  return userEvent.setup()
}
const tell = (next: DocEditorReport) => act(async () => void (await mockEditor?.onReport(next)))

beforeEach(() => {
  jest.clearAllMocks()
  mockCanGoBack = true
  mockEditor = null
  mockDoc.mockResolvedValue(doc())
})
afterEach(async () => {
  for (const { client, unmount } of opened.splice(0)) {
    await unmount()
    client.clear()
  }
})

describe('@m1.4 mobile document page (D7)', () => {
  it('opens the editor on this document, at the collaboration endpoint next to the API', async () => {
    await show(<DocScreen id={DOC_ID} />)

    await waitFor(() => expect(screen.getByTestId('header-title')).toHaveTextContent('Studio notes'))
    expect(mockEditor).toMatchObject({
      endpoint: 'wss://app.example.test/collab',
      documentName: `doc:org-1:${DOC_ID}`,
      userId: 'user-1'
    })
    expect(mockEditor?.labels['placeholder']).toBe('doc.editor.placeholder')
    // A theme colour that is known is passed on; the rest fall back to the built-in ones.
    expect(mockEditor?.colors['primary']).toBe('#123456')
    expect(mockEditor?.colors['background']).toMatch(/^#/)
  })

  it('shows a placeholder until the text has arrived, then the saving state as it changes', async () => {
    await show(<DocScreen id={DOC_ID} />)
    expect(screen.getByTestId('doc-loading')).toBeOnTheScreen()
    expect(screen.getByTestId('doc-status-connecting')).toBeOnTheScreen()

    await tell(report())
    expect(screen.queryByTestId('doc-loading')).toBeNull()
    expect(screen.getByTestId('doc-status-saved')).toBeOnTheScreen()

    await tell(report({ pendingChanges: true }))
    expect(screen.getByTestId('doc-status-saving')).toBeOnTheScreen()
  })

  it('keeps the text on screen without a connection and says changes are kept (A5)', async () => {
    await show(<DocScreen id={DOC_ID} />)

    await tell(report({ connection: 'offline', synced: false, pendingChanges: true }))

    expect(screen.getByTestId('doc-status-offline')).toBeOnTheScreen()
    expect(screen.queryByTestId('doc-loading')).toBeNull()
  })

  it('tells a viewer the document is view only', async () => {
    await show(<DocScreen id={DOC_ID} />)

    await tell(report({ canEdit: false }))

    expect(screen.getByTestId('doc-view-only')).toBeOnTheScreen()
  })

  it('hands the editor a token, and the refusal status when there is none', async () => {
    const token = { token: 'abc', expiresAt: now, documentName: 'doc', role: 'editor', user: { id: 'user-1' } }
    mockToken.mockResolvedValueOnce(token)
    await show(<DocScreen id={DOC_ID} />)

    await expect(mockEditor?.fetchToken()).resolves.toEqual({ ok: true, token })
    expect(mockToken).toHaveBeenCalledWith({ organizationId: 'org-1', id: DOC_ID })

    mockToken.mockRejectedValueOnce(Object.assign(new Error('no'), { status: 403 }))
    await expect(mockEditor?.fetchToken()).resolves.toEqual({ ok: false, status: 403 })
    mockToken.mockRejectedValueOnce(new Error('network down'))
    await expect(mockEditor?.fetchToken()).resolves.toEqual({ ok: false, status: null })
  })

  it.each([
    ['forbidden', () => mockDoc.mockRejectedValue(Object.assign(new Error('no'), { status: 403 }))],
    ['not_found', () => mockDoc.mockRejectedValue({ response: { status: 404 } })],
    ['trashed', () => mockDoc.mockResolvedValue(doc({ deletedAt: now }))]
  ] as const)('explains a document that cannot be opened: %s', async (problem, arrange) => {
    arrange()
    await show(<DocScreen id={DOC_ID} />)

    expect(await screen.findByTestId(`doc-problem-${problem}`)).toBeOnTheScreen()
    expect(screen.queryByTestId('doc-editor')).toBeNull()
  })

  it('closes the editor when the collaboration server says access is gone', async () => {
    await show(<DocScreen id={DOC_ID} />)
    await tell(report())

    await tell(report({ denied: 'forbidden', canEdit: false }))
    expect(screen.getByTestId('doc-problem-forbidden')).toBeOnTheScreen()
    expect(screen.queryByTestId('doc-editor')).toBeNull()
  })

  it('goes back to where the person came from, or the Library when opened directly', async () => {
    const user = await show(<DocScreen id={DOC_ID} />)
    await user.press(screen.getByTestId('navigation-back'))
    expect(mockBack).toHaveBeenCalledTimes(1)

    mockCanGoBack = false
    await user.press(screen.getByTestId('navigation-back'))
    expect(mockReplace).toHaveBeenCalledWith('/dashboard/library')
  })

  it('opens a document from a list straight into its text, and other assets into their details', async () => {
    const row = (overrides: Partial<Asset>) =>
      ({
        id: DOC_ID,
        type: 'doc',
        status: 'ready',
        title: 'Studio notes',
        mime: 'x',
        sizeBytes: 1,
        thumbnailUrl: null,
        source: 'upload',
        createdAt: now,
        ...overrides
      }) as Asset
    const user = await show(
      <>
        <AssetRow asset={row({})} />
        <AssetRow asset={row({ id: 'image-1', type: 'image', title: 'Harbor' })} />
        <AssetRow asset={row({ id: 'doc-2', status: 'processing', title: 'Clipping' })} />
      </>
    )

    await user.press(screen.getByLabelText(/Studio notes/))
    await user.press(screen.getByLabelText(/Harbor/))
    await user.press(screen.getByLabelText(/Clipping/))

    expect(mockNavigate.mock.calls.map(([path]) => path)).toEqual([
      `/dashboard/doc/${DOC_ID}`,
      '/dashboard/asset/image-1',
      '/dashboard/asset/doc-2'
    ])
  })

  it('offers the text from the details of a document, which is where a push lands', async () => {
    const detail = (overrides: Partial<AssetDetail>) =>
      ({
        id: DOC_ID,
        type: 'doc',
        status: 'ready',
        title: 'Clipped article',
        mime: 'application/vnd.postfly.doc',
        sizeBytes: 1,
        thumbnailUrl: null,
        source: 'share',
        sourceUrl: null,
        projectId: null,
        tagIds: [],
        versions: [],
        createdAt: now,
        ...overrides
      }) as AssetDetail
    mockAsset.mockResolvedValueOnce(detail({}))
    const user = await show(<AssetDetailScreen id={DOC_ID} />)

    await user.press(await screen.findByTestId('asset-detail-open-doc'))
    expect(mockNavigate).toHaveBeenCalledWith(`/dashboard/doc/${DOC_ID}`)

    // An image has no text to open.
    mockAsset.mockResolvedValueOnce(detail({ id: 'image-1', type: 'image', title: 'Harbor' }))
    await show(<AssetDetailScreen id="image-1" />)
    await screen.findByText('Harbor')
    expect(screen.queryByTestId('asset-detail-open-doc')).toBeNull()
  })
})

describe('@m1.4 document page helpers', () => {
  it('names the state shown under the title', () => {
    expect(docStatus(null)).toBe('connecting')
    expect(docStatus(report({ synced: false }))).toBe('connecting')
    expect(docStatus(report())).toBe('saved')
    expect(docStatus(report({ pendingChanges: true }))).toBe('saving')
    expect(docStatus(report({ connection: 'offline', synced: false }))).toBe('offline')
  })

  it('finds the collaboration endpoint for secure and local servers', () => {
    expect(collabEndpoint('https://app.example.test')).toBe('wss://app.example.test/collab')
    expect(collabEndpoint('http://127.0.0.1:8000')).toBe('ws://127.0.0.1:8000/collab')
  })

  it('reads the status of a failed request wherever the client put it', () => {
    expect(statusOf({ status: 403 })).toBe(403)
    expect(statusOf({ response: { status: 404 } })).toBe(404)
    expect(statusOf(new Error('network'))).toBeNull()
    expect(statusOf(null)).toBeNull()
  })
})
