import { render, screen, userEvent } from '@testing-library/react-native'

import { ONBOARDING_DURATION, ONBOARDING_LOOPS, ONBOARDING_PAGES } from '~/modules/onboarding/pages'
import { WelcomeScreen } from '~/modules/onboarding/welcome-screen'

const mockNavigate = jest.fn()
// The animations are hidden from assistive technology, so queries must ask for them explicitly.
const hidden = { includeHiddenElements: true }

// The screen and its animations are real. Only the visual library's primitives are replaced by
// plain native views (it loads native drawing modules), and the pager shows every page at once.
jest.mock('@libs/ui-native', () => {
  const React = jest.requireActual<typeof import('react')>('react')
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  const Icon = () => null
  return {
    Text: Native.Text,
    Button: ({ children, ...props }: React.ComponentProps<typeof Native.Pressable>) => (
      <Native.Pressable accessibilityRole="button" {...props}>
        {children}
      </Native.Pressable>
    ),
    Slider: Native.View,
    SliderList: ({
      data,
      renderItem
    }: {
      data: readonly string[]
      renderItem: (info: { item: string; index: number }) => React.ReactNode
    }) => (
      <Native.View>
        {data.map((item, index) => (
          <React.Fragment key={item}>{renderItem({ item, index })}</React.Fragment>
        ))}
      </Native.View>
    ),
    SliderListItem: Native.View,
    SliderPaginationDots: Native.View,
    SliderPaginationDot: () => <Native.View testID="onboarding-dot" />,
    Icons: new Proxy({}, { get: () => Icon })
  }
})
// Jest has no native animation thread, and the animation library cannot load without one. This
// stand-in computes every animated style once, at the value the animation starts from, so the
// drawing code of all five animations still runs.
jest.mock('react-native-reanimated', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  const settled = (value: number) => value
  return {
    __esModule: true,
    default: { View: Native.View },
    cancelAnimation: jest.fn(),
    Easing: { bezier: () => settled },
    Extrapolation: { CLAMP: 'clamp' },
    interpolate: (value: number, [start, end]: number[], [from, to]: number[]) =>
      from + (to - from) * Math.min(1, Math.max(0, (value - start) / (end - start))),
    useAnimatedStyle: (style: () => object) => style(),
    useReducedMotion: () => false,
    useSharedValue: (value: number) => ({ value }),
    withDelay: (_delay: number, value: number) => value,
    withRepeat: settled,
    withSequence: (...values: number[]) => values[0],
    withTiming: settled
  }
})
jest.mock('@libs/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
jest.mock('expo-router', () => ({ router: { navigate: (...args: unknown[]) => mockNavigate(...args) } }))
jest.mock('~/modules/common/hooks/use-theme', () => ({ useTheme: () => ({ resolvedTheme: 'light' }) }))
jest.mock('~/modules/common/styled', () => {
  const Native = jest.requireActual<typeof import('react-native')>('react-native')
  return { SafeAreaView: Native.View }
})

describe('welcome screen', () => {
  it('shows one animation, one title and one sentence for each page', async () => {
    await render(<WelcomeScreen />)

    expect(ONBOARDING_PAGES).toEqual(['brand', 'save', 'organize', 'create', 'publish'])
    for (const page of ONBOARDING_PAGES) {
      const pageView = screen.getByTestId(`onboarding-page-${page}`)
      expect(pageView).toContainElement(screen.getByTestId(`onboarding-animation-${page}`, hidden))
      expect(pageView).toContainElement(screen.getByText(`onboarding.${page}.title`))
      expect(pageView).toContainElement(screen.getByText(`onboarding.${page}.description`))
    }
    expect(screen.getAllByTestId(/^onboarding-animation-/, hidden)).toHaveLength(ONBOARDING_PAGES.length)
    expect(screen.getAllByTestId('onboarding-dot')).toHaveLength(ONBOARDING_PAGES.length)
  })

  it('keeps the animations out of the screen reader, which reads the title and sentence instead', async () => {
    await render(<WelcomeScreen />)

    expect(screen.getByTestId('onboarding-animation-save', hidden).props.accessibilityElementsHidden).toBe(true)
    expect(screen.getAllByRole('heading')).toHaveLength(ONBOARDING_PAGES.length)
  })

  it('starts sign-up and sign-in from any page', async () => {
    await render(<WelcomeScreen />)
    const user = userEvent.setup()

    await user.press(screen.getByTestId('welcome-register'))
    expect(mockNavigate).toHaveBeenLastCalledWith('/auth/register')

    await user.press(screen.getByTestId('welcome-login'))
    expect(mockNavigate).toHaveBeenLastCalledWith('/auth/login')
  })

  it('plays the brand page once and repeats the feature pages', () => {
    expect(ONBOARDING_LOOPS).toEqual({ brand: false, save: true, organize: true, create: true, publish: true })
    for (const page of ONBOARDING_PAGES) {
      expect(ONBOARDING_DURATION[page]).toBeGreaterThanOrEqual(1000)
      expect(ONBOARDING_DURATION[page]).toBeLessThanOrEqual(2000)
    }
  })
})
