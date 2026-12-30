import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react-native'

import UserLayout from '~/app/dashboard/(user)/_layout'
import { pathsConfig } from '~/config/paths'

interface ScreenProps {
  name: string
  options: { title?: string; href?: null; tabBarButtonTestID?: string; headerRight?: () => ReactNode }
}
const mockScreens: ScreenProps[] = []
let mockTabsProps: Record<string, unknown> = {}

// The navigator is the boundary: it records what the layout registers, in order.
jest.mock('expo-router', () => {
  const Tabs = ({ children, ...props }: { children: ReactNode }) => {
    mockTabsProps = props
    return children
  }
  Tabs.Screen = (props: ScreenProps) => {
    mockScreens.push(props)
    return null
  }
  return { Tabs }
})
jest.mock('@libs/ui-native', () => ({ Icons: new Proxy({}, { get: () => () => null }) }))
jest.mock('@libs/ui-core', () => ({ cn: () => '' }))
jest.mock('@libs/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
jest.mock('~/modules/common/layout/scaffold', () => ({ TabHeader: () => null }))
jest.mock('~/modules/common/styled', () => ({ TabBarLabel: () => null }))
jest.mock('~/modules/product/library-upload-button', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return { LibraryUploadButton: () => <Native.View testID="library-upload" /> }
})

describe('bottom tabs (D-063)', () => {
  beforeEach(() => {
    mockScreens.length = 0
  })

  it('are Radar, Library, Capture, Publish and Me, with Radar first and no Home', async () => {
    await render(<UserLayout />)

    const tabs = mockScreens.filter(tab => tab.options.href !== null)
    expect(tabs.map(tab => tab.options.tabBarButtonTestID)).toEqual([
      'tab-radar',
      'tab-library',
      'tab-capture',
      'tab-publish',
      'tab-me'
    ])
    expect(tabs.map(tab => tab.options.title)).toEqual([
      'nav.radar',
      'nav.library',
      'nav.capture',
      'nav.publish',
      'nav.me'
    ])
    // The first tab is the screen at the dashboard's own address: the one the app opens on.
    expect(tabs[0]?.name).toBe('index')
    expect(pathsConfig.dashboard.user.radar).toBe(pathsConfig.dashboard.user.index)
  })

  it('registers nothing but the five tabs: settings pages are pushed over the tabs, not hidden among them', async () => {
    await render(<UserLayout />)

    // A hidden tab cannot be opened in Expo Router 58: its address redirects to the first tab (D-068).
    expect(mockScreens.map(tab => tab.name)).toEqual(['index', 'library', 'capture', 'publish', 'me'])
    expect(mockScreens.some(tab => tab.options.href === null)).toBe(false)
    expect(mockTabsProps.backBehavior).toBe('history')
  })

  it('gives only the Library a header action: upload', async () => {
    await render(<UserLayout />)

    const withAction = mockScreens.filter(tab => tab.options.headerRight)
    expect(withAction.map(tab => tab.name)).toEqual(['library'])
    await render(<>{withAction[0]?.options.headerRight?.()}</>)
    expect(screen.getByTestId('library-upload')).toBeOnTheScreen()
  })
})
