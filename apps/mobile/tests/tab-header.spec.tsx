import type { ReactNode } from 'react'

import { render, screen } from '@testing-library/react-native'
import { StyleSheet, Text } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import { TabHeader } from '~/modules/common/layout/scaffold'

jest.mock('@libs/ui-native', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return { Button: Native.Pressable, Text: Native.Text }
})

const frame = { x: 0, y: 0, width: 390, height: 844 }
const Device = ({ top, children }: { top: number; children: ReactNode }) => (
  <SafeAreaProvider initialMetrics={{ frame, insets: { top, left: 0, right: 0, bottom: 0 } }}>
    {children}
  </SafeAreaProvider>
)

describe('tab header (D-063)', () => {
  // 59: iPhone with a Dynamic Island. 24: an Android status bar. 0: nothing to avoid.
  it.each([59, 24, 0])('puts the title below a top inset of %i and leaves room for a finger', async top => {
    await render(
      <Device top={top}>
        <TabHeader title="Library" right={<Text>Upload</Text>} />
      </Device>
    )

    const style = StyleSheet.flatten(screen.getByTestId('tab-header').props.style) as {
      paddingTop: number
      minHeight: number
    }
    expect(style.paddingTop).toBeGreaterThan(top)
    expect(style.minHeight - style.paddingTop).toBeGreaterThanOrEqual(44)
    expect(screen.getByRole('heading', { name: 'Library' })).toBeOnTheScreen()
    expect(screen.getByText('Upload')).toBeOnTheScreen()
  })
})
