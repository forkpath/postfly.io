import type { ReactNode } from 'react'
import type { LibraryFilterState } from '~/modules/product/library-filter'

import { render, screen, userEvent, within } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import { EMPTY_LIBRARY_FILTER } from '~/modules/product/library-filter'
import { LibraryFilterSheet } from '~/modules/product/library-filter-sheet'

// The visual library loads optional native drawing modules. Keep its boundary small:
// the sheet, its options and the native Pressable are real.
jest.mock('@libs/ui-native', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return { Button: Native.Pressable, Text: Native.Text }
})
jest.mock('@libs/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
jest.mock('~/modules/common/styled', () => ({
  ScrollView: jest.requireActual<typeof import('react-native')>('react-native').ScrollView
}))

const PROJECTS = [
  {
    id: 'p-1',
    name: 'Talks',
    color: null,
    sortOrder: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z'
  }
]
const TAGS = [
  { id: 't-1', name: 'draft', color: null, createdAt: '2026-12-01T00:00:00.000Z' },
  { id: 't-2', name: 'final', color: null, createdAt: '2026-12-01T00:00:00.000Z' }
]

const METRICS = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }
const Screen = ({ children }: { children: ReactNode }) => (
  <SafeAreaProvider initialMetrics={METRICS}>{children}</SafeAreaProvider>
)

async function open(state: LibraryFilterState = EMPTY_LIBRARY_FILTER) {
  const onChange = jest.fn()
  const onClose = jest.fn()
  await render(
    <Screen>
      <LibraryFilterSheet open state={state} projects={PROJECTS} tags={TAGS} onChange={onChange} onClose={onClose} />
    </Screen>
  )
  return { onChange, onClose, user: userEvent.setup() }
}

describe('@m1.4 Library filter sheet', () => {
  it('applies each choice at once: date, project and tags', async () => {
    const { onChange, user } = await open()

    await user.press(screen.getByTestId('library-range-last7d'))
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIBRARY_FILTER, range: 'last7d' })

    await user.press(screen.getByTestId('library-project-Talks'))
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIBRARY_FILTER, projectId: 'p-1' })

    await user.press(screen.getByTestId('library-project-none'))
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIBRARY_FILTER, projectId: 'none' })

    await user.press(screen.getByTestId('library-tag-final'))
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIBRARY_FILTER, tagIds: ['t-2'] })
  })

  it('marks what is chosen, removes a chosen tag, and clears everything it set', async () => {
    const state = { ...EMPTY_LIBRARY_FILTER, type: 'video' as const, range: 'today' as const, tagIds: ['t-1'] }
    const { onChange, onClose, user } = await open(state)

    expect(screen.getByTestId('library-range-today')).toBeSelected()
    expect(screen.getByTestId('library-range-any')).not.toBeSelected()
    expect(screen.getByTestId('library-tag-draft')).toBeSelected()
    expect(screen.getByTestId('library-project-any')).toBeSelected()

    await user.press(screen.getByTestId('library-tag-draft'))
    expect(onChange).toHaveBeenLastCalledWith({ ...state, tagIds: [] })

    await user.press(screen.getByTestId('library-filter-clear'))
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_LIBRARY_FILTER, type: 'video' })

    await user.press(screen.getByTestId('library-filter-done'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('offers no clear button while nothing is set, and says so when there are no tags', async () => {
    const onChange = jest.fn()
    await render(
      <Screen>
        <LibraryFilterSheet
          open
          state={EMPTY_LIBRARY_FILTER}
          projects={[]}
          tags={[]}
          onChange={onChange}
          onClose={jest.fn()}
        />
      </Screen>
    )
    expect(screen.queryByTestId('library-filter-clear')).toBeNull()
    expect(screen.getByText('library.tags.empty')).toBeTruthy()
  })

  // The frame every short task uses (D-063): nothing of it may sit under the status bar or the
  // home indicator, on any device.
  it('starts below the status bar and keeps its last button above the home indicator', async () => {
    const { onClose, user } = await open()

    const sheet = screen.getByTestId('library-filter-sheet')
    const { paddingTop } = StyleSheet.flatten(sheet.parent?.props.style ?? {}) as { paddingTop?: number }
    expect(paddingTop).toBeGreaterThan(METRICS.insets.top)
    const { paddingBottom } = StyleSheet.flatten(sheet.props.style) as { paddingBottom?: number }
    expect(paddingBottom).toBeGreaterThan(METRICS.insets.bottom)

    // The title and "Done" are inside the panel, not in a bar above it.
    expect(within(sheet).getByRole('heading', { name: 'library.filters.title' })).toBeOnTheScreen()
    expect(within(sheet).getByTestId('library-filter-done')).toBeOnTheScreen()

    // The same action again at the bottom, within reach of a thumb.
    await user.press(within(sheet).getByTestId('library-filter-done-bottom'))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(within(sheet).getByTestId('library-filter-done-bottom')).toHaveTextContent('library.filters.show')
  })

  it('closes when the dimmed area outside it is tapped', async () => {
    const { onClose, user } = await open()

    // The panel is modal for a screen reader, which closes it with Done; the dimmed area is for touch.
    await user.press(screen.getByTestId('library-filter-sheet-scrim', { includeHiddenElements: true }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
