import type { ReactElement } from 'react'
import type { Asset, Job } from '@libs/asset-contract'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

import { render, screen, userEvent, waitFor, within } from '@testing-library/react-native'

import { ActivityScreen } from '~/modules/product/activity-screen'
import { HOME_RECENT_LIMIT, HomeScreen } from '~/modules/product/home-screen'
import { isInProgress, JOBS_LIMIT } from '~/modules/product/use-jobs'

const mockAssets = jest.fn()
const mockJobs = jest.fn()
const mockRetry = jest.fn()
const mockNavigate = jest.fn()
const mockBack = jest.fn()
const mockReplace = jest.fn()
let mockCanGoBack = true
let mockUploads: Array<{ key: string; name: string; state: string; percent: number }> = []

// Boundaries: the server (through the API client), navigation and the upload queue. The screens,
// the rows and the wording choices are real.
jest.mock('@libs/api-client', () => ({
  contentKeys: {
    jobs: (organizationId: string) => ['jobs', organizationId],
    assets: (organizationId: string) => ['assets', organizationId]
  },
  contentQueries: {
    assets: (_api: unknown, params: { organizationId: string }) => ({
      queryKey: ['assets', params.organizationId, 'list', params],
      queryFn: () => mockAssets(params)
    }),
    jobs: (_api: unknown, params: { organizationId: string }) => ({
      queryKey: ['jobs', params.organizationId, 'list', params],
      queryFn: () => mockJobs(params)
    })
  },
  contentMutations: {
    retryJob: {
      options: (_api: unknown, _scope: unknown, options: Record<string, unknown>) => ({
        mutationFn: (input: { id: string }) => mockRetry(input),
        ...options
      })
    }
  }
}))
jest.mock('@libs/common', () => ({ logger: { info: jest.fn(), error: jest.fn() } }))
jest.mock('expo-router', () => ({
  router: {
    navigate: (path: string) => mockNavigate(path),
    back: () => mockBack(),
    replace: (path: string) => mockReplace(path),
    canGoBack: () => mockCanGoBack
  }
}))
jest.mock('expo-image', () => ({ Image: () => null }))
jest.mock('@libs/ui-native', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  const Nothing = () => null
  return {
    Button: Native.Pressable,
    Text: Native.Text,
    Progress: Nothing,
    Skeleton: Nothing,
    Icons: new Proxy({}, { get: () => Nothing })
  }
})
jest.mock('@libs/i18n', () => {
  const t = (key: string, options?: Record<string, unknown>) => (options ? `${key} ${JSON.stringify(options)}` : key)
  return { useTranslation: () => ({ t, i18n: { language: 'en' } }) }
})
jest.mock('~/lib/api', () => ({ api: { name: 'api' } }))
jest.mock('~/modules/common/layout/header', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return {
    BaseHeader: ({ onBack, title }: { onBack: () => void; title: string }) => (
      <Native.Pressable testID="navigation-back" onPress={onBack}>
        <Native.Text>{title}</Native.Text>
      </Native.Pressable>
    )
  }
})
jest.mock('~/modules/common/styled', () => ({
  ScrollView: jest.requireActual<typeof import('react-native')>('react-native').ScrollView
}))
jest.mock('~/modules/organization/invitations/user/user-organization-invitations', () => ({
  UserOrganizationInvitationsBanner: () => null
}))
jest.mock('~/modules/product/product-provider', () => ({
  useProduct: () => ({
    organizationId: 'org-1',
    uploads: { items: mockUploads, retry: jest.fn(), dismiss: jest.fn() }
  })
}))

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const now = '2026-12-19T10:00:00.000Z'

function asset(n: number, overrides: Partial<Asset> = {}): Asset {
  return {
    id: id(n),
    type: 'image',
    status: 'ready',
    title: `Harbor ${n}`,
    mime: 'image/jpeg',
    sizeBytes: 2048,
    width: 800,
    height: 600,
    durationMs: null,
    thumbnailUrl: null,
    source: 'upload',
    createdAt: now,
    ...overrides
  } as Asset
}
function job(n: number, overrides: Partial<Job> = {}): Job {
  return {
    id: id(100 + n),
    type: 'media.extract-metadata',
    status: 'succeeded',
    progress: 100,
    assetId: id(n),
    assetTitle: `Clip ${n}`,
    parentRunId: null,
    attempts: 1,
    error: null,
    createdAt: now,
    updatedAt: now,
    startedAt: now,
    finishedAt: now,
    ...overrides
  }
}

const opened: Array<{ client: QueryClient; unmount: () => unknown }> = []

async function show(element: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { gcTime: 0 } } })
  const { unmount } = await render(<QueryClientProvider client={client}>{element}</QueryClientProvider>)
  opened.push({ client, unmount })
  return userEvent.setup()
}

// The lists refresh on a timer; stop them so nothing outlives a case.
afterEach(async () => {
  for (const { client, unmount } of opened.splice(0)) {
    await unmount()
    client.clear()
  }
})

beforeEach(() => {
  jest.clearAllMocks()
  mockCanGoBack = true
  mockUploads = []
  mockAssets.mockResolvedValue({ items: [], nextCursor: null })
  mockJobs.mockResolvedValue({ items: [], nextCursor: null })
})

describe('@m1.4 D6 Home on the phone', () => {
  it('lists the latest assets and says nothing is running', async () => {
    mockAssets.mockResolvedValue({ items: [asset(1), asset(2, { type: 'doc' })], nextCursor: null })
    mockJobs.mockResolvedValue({ items: [job(1)], nextCursor: null })
    const user = await show(<HomeScreen />)

    expect(await screen.findByText('Harbor 1')).toBeOnTheScreen()
    expect(screen.getByText('Harbor 2')).toBeOnTheScreen()
    expect(screen.getByTestId('home-nothing-running')).toHaveTextContent('home.nothingRunning')
    // A finished job is history: it belongs to Activity, not to "In progress".
    expect(screen.queryByText('Clip 1')).toBeNull()
    expect(mockAssets).toHaveBeenCalledWith({ organizationId: 'org-1', limit: HOME_RECENT_LIMIT })
    expect(mockJobs).toHaveBeenCalledWith({ organizationId: 'org-1', limit: JOBS_LIMIT })

    await user.press(screen.getByText('Harbor 1'))
    expect(mockNavigate).toHaveBeenCalledWith(`/dashboard/asset/${id(1)}`)
    await user.press(screen.getByTestId('home-view-all'))
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard/library')
    await user.press(screen.getByTestId('home-activity'))
    expect(mockNavigate).toHaveBeenCalledWith('/dashboard/activity')
  })

  it('shows uploads from this phone and unfinished jobs under In progress (A4)', async () => {
    mockUploads = [{ key: 'u1', name: 'IMG_1.jpg', state: 'uploading', percent: 40 }]
    mockAssets.mockResolvedValue({ items: [asset(1)], nextCursor: null })
    mockJobs.mockResolvedValue({
      items: [
        job(1, { status: 'running', progress: 30, finishedAt: null, type: 'ingest.url', assetTitle: null }),
        job(2, { status: 'queued', finishedAt: null }),
        job(3)
      ],
      nextCursor: null
    })
    await show(<HomeScreen />)

    const section = within(await screen.findByTestId('home-in-progress'))
    expect(section.getByTestId('upload-uploading')).toHaveTextContent(/library\.uploadProgress \{"percent":40\}/)
    await waitFor(() => expect(section.getByTestId('job-running')).toBeOnTheScreen())
    expect(section.getByTestId('job-running')).toHaveTextContent(/activity\.sharedLink/)
    expect(section.getByTestId('job-running')).toHaveTextContent(/library\.uploadProgress \{"percent":30\}/)
    expect(section.getByTestId('job-queued')).toHaveTextContent(/Clip 2/)
    expect(section.queryByTestId('job-succeeded')).toBeNull()
    expect(screen.queryByTestId('home-nothing-running')).toBeNull()
  })

  it('is an empty state in a workspace with nothing in it', async () => {
    await show(<HomeScreen />)
    expect(await screen.findByTestId('home-empty')).toBeOnTheScreen()
    expect(screen.queryByTestId('home-screen')).toBeNull()
  })

  it('keeps the page when the workspace is empty but a file is uploading', async () => {
    mockUploads = [{ key: 'u1', name: 'IMG_1.jpg', state: 'queued', percent: 0 }]
    await show(<HomeScreen />)

    expect(await screen.findByTestId('upload-queued')).toBeOnTheScreen()
    expect(screen.queryByTestId('home-empty')).toBeNull()
  })

  it('says so when the lists cannot be loaded', async () => {
    mockAssets.mockRejectedValue(new Error('offline'))
    mockJobs.mockRejectedValue(new Error('offline'))
    await show(<HomeScreen />)

    expect(await screen.findByTestId('home-recent-error')).toHaveTextContent('home.loadFailed')
    await waitFor(() => expect(screen.getByTestId('home-nothing-running')).toHaveTextContent('home.loadFailed'))
  })
})

describe('@m1.4 D6 Activity on the phone', () => {
  const FAILED = job(2, {
    status: 'failed',
    type: 'ingest.url',
    assetTitle: null,
    error: { code: 'url_too_large', message: 'body exceeded 20971520 bytes at /tmp/job-2' }
  })

  it('lists recent jobs with what they are, their state and a reason a person can read', async () => {
    mockJobs.mockResolvedValue({
      items: [
        job(1, { status: 'running', progress: 30, finishedAt: null, type: 'media.make-preview' }),
        FAILED,
        job(3)
      ],
      nextCursor: null
    })
    await show(<ActivityScreen />)

    const running = await screen.findByTestId('job-running')
    expect(running).toHaveTextContent(/Clip 1/)
    expect(running).toHaveTextContent(/activity\.type\.makePreview/)
    expect(running).toHaveTextContent(/activity\.status\.running/)
    const failed = screen.getByTestId('job-failed')
    expect(failed).toHaveTextContent(/activity\.sharedLink/)
    expect(within(failed).getByTestId('job-reason')).toHaveTextContent('activity.reason.linkTooLarge')
    // The worker's own message names internal paths; it never reaches the screen.
    expect(failed).not.toHaveTextContent(/20971520/)
    expect(within(running).queryByTestId('job-retry')).toBeNull()
    expect(within(screen.getByTestId('job-succeeded')).queryByTestId('job-retry')).toBeNull()
  })

  it('retries a failed job and reads the list again', async () => {
    mockJobs.mockResolvedValue({ items: [FAILED], nextCursor: null })
    mockRetry.mockResolvedValue({ ...FAILED, status: 'queued', error: null })
    const user = await show(<ActivityScreen />)
    await screen.findByTestId('job-failed')
    mockJobs.mockResolvedValue({
      items: [{ ...FAILED, status: 'queued', error: null, finishedAt: null }],
      nextCursor: null
    })

    await user.press(screen.getByTestId('job-retry'))

    expect(mockRetry).toHaveBeenCalledWith({ id: FAILED.id })
    expect(await screen.findByTestId('job-queued')).toBeOnTheScreen()
    expect(screen.queryByTestId('job-failed')).toBeNull()
  })

  it('says so when a retry is refused, and shows the real state', async () => {
    mockJobs.mockResolvedValue({ items: [FAILED], nextCursor: null })
    mockRetry.mockRejectedValue(new Error('409'))
    const user = await show(<ActivityScreen />)
    await screen.findByTestId('job-failed')

    await user.press(screen.getByTestId('job-retry'))

    await waitFor(() => expect(screen.getByTestId('job-reason')).toHaveTextContent('activity.retryFailed'))
    await waitFor(() => expect(mockJobs.mock.calls.length).toBeGreaterThanOrEqual(2))
  })

  it('shows uploads from this phone above the jobs, and says so when nothing was processed yet', async () => {
    mockUploads = [{ key: 'u1', name: 'IMG_1.jpg', state: 'failed', percent: 10 }]
    await show(<ActivityScreen />)
    expect(await screen.findByTestId('upload-failed')).toBeOnTheScreen()
    expect(await screen.findByTestId('activity-empty')).toHaveTextContent(/activity\.empty/)
  })

  it('says so when jobs cannot be loaded', async () => {
    mockJobs.mockRejectedValue(new Error('offline'))
    await show(<ActivityScreen />)
    expect(await screen.findByTestId('activity-error')).toHaveTextContent(/activity\.loadFailed/)
  })

  it('goes back to where the person came from, or Home when opened from a push', async () => {
    const user = await show(<ActivityScreen />)
    await user.press(screen.getByTestId('navigation-back'))
    expect(mockBack).toHaveBeenCalledTimes(1)

    mockCanGoBack = false
    await user.press(screen.getByTestId('navigation-back'))
    expect(mockReplace).toHaveBeenCalledWith('/dashboard')
  })

  it('counts queued and running jobs as in progress', () => {
    expect(isInProgress({ status: 'queued' })).toBe(true)
    expect(isInProgress({ status: 'running' })).toBe(true)
    expect(isInProgress({ status: 'succeeded' })).toBe(false)
    expect(isInProgress({ status: 'failed' })).toBe(false)
    expect(isInProgress({ status: 'canceled' })).toBe(false)
  })
})
