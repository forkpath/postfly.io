import type { ReactNode } from 'react'

import { Modal, Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { Button, Text } from '@libs/ui-native'

/**
 * Every screen is built from one of three frames, and each frame reads the device's safe area
 * itself. A screen never positions its own title or buttons, so nothing can end up under the
 * status bar, the Dynamic Island, the home indicator or Android's system bars.
 *
 *  - a tab: `TabHeader` (large title below the top inset);
 *  - a screen pushed on top: `BaseHeader` in `header.tsx` (back, centred title, one action);
 *  - a short task such as filters, a picker or a form: `Sheet` below, never a full-screen page.
 */

/** Room kept between the system's top area and the first thing the app draws. */
const TOP_GAP = 8
/** A sheet starts this far below the top inset, so the screen behind stays visible above it. */
const SHEET_TOP_GAP = 12
/** Smallest height of a row that holds something to tap. */
const TOUCH_TARGET = 44

interface TabHeaderProps {
  readonly title: string
  /** One or two actions for this tab, shown at the trailing edge. */
  readonly right?: ReactNode
}

/** The header of a tab: its name as a large title, starting below the top inset. */
export const TabHeader = ({ title, right }: TabHeaderProps) => {
  const insets = useSafeAreaInsets()

  return (
    <View
      testID="tab-header"
      className="bg-background flex-row items-center justify-between gap-3 px-6 pb-2"
      style={{ paddingTop: insets.top + TOP_GAP, minHeight: insets.top + TOP_GAP + TOUCH_TARGET }}
    >
      <Text role="heading" className="font-sans-bold flex-1 text-3xl tracking-tight" numberOfLines={1}>
        {title}
      </Text>
      {right}
    </View>
  )
}

interface SheetAction {
  readonly label: string
  readonly onPress: () => void
  readonly testID?: string
}

interface SheetProps {
  readonly open: boolean
  readonly onClose: () => void
  readonly title: string
  readonly testID?: string
  /** Optional action at the leading edge of the header, such as "Reset". */
  readonly secondary?: SheetAction
  /** The action that finishes the task. It is in the header and again at the bottom, within reach. */
  readonly primary: SheetAction
  /** Label of the bottom button when it should say more than the header one, e.g. "Show results". */
  readonly primaryFooterLabel?: string
  readonly children: ReactNode
}

/**
 * A panel that slides up for a short task. It starts below the top inset, carries its own header
 * inside the panel and keeps its last button above the bottom inset. Tapping the dimmed area or
 * the system back button closes it.
 */
export const Sheet = ({
  open,
  onClose,
  title,
  testID,
  secondary,
  primary,
  primaryFooterLabel,
  children
}: SheetProps) => {
  const insets = useSafeAreaInsets()

  return (
    <Modal
      visible={open}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View className="flex-1 bg-black/30" style={{ paddingTop: insets.top + SHEET_TOP_GAP }}>
        <Pressable
          testID={testID ? `${testID}-scrim` : undefined}
          accessible={false}
          className="absolute inset-0"
          onPress={onClose}
        />
        <View
          testID={testID}
          accessibilityViewIsModal
          className="bg-background flex-1 overflow-hidden rounded-t-3xl"
          style={{ paddingBottom: insets.bottom + TOP_GAP }}
        >
          <View className="items-center pt-2 pb-1">
            <View className="bg-border h-1.5 w-9 rounded-full" />
          </View>

          <View className="flex-row items-center gap-3 px-6" style={{ minHeight: TOUCH_TARGET }}>
            <View className="flex-1 items-start">
              {secondary && (
                <Button testID={secondary.testID} size="sm" variant="ghost" onPress={secondary.onPress}>
                  <Text>{secondary.label}</Text>
                </Button>
              )}
            </View>
            <Text role="heading" className="font-sans-semibold text-lg" numberOfLines={1}>
              {title}
            </Text>
            <View className="flex-1 items-end">
              <Button testID={primary.testID} size="sm" onPress={primary.onPress}>
                <Text>{primary.label}</Text>
              </Button>
            </View>
          </View>

          <View className="flex-1">{children}</View>

          <View className="px-6 pt-2">
            <Button
              testID={primary.testID ? `${primary.testID}-bottom` : undefined}
              size="lg"
              onPress={primary.onPress}
            >
              <Text>{primaryFooterLabel ?? primary.label}</Text>
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  )
}
