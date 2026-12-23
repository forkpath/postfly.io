import type { ReactNode } from 'react'
import type { OnboardingPage } from '~/modules/onboarding/pages'
import type { SharedValue } from 'react-native-reanimated'

import { useEffect } from 'react'

import { View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming
} from 'react-native-reanimated'
import Svg, { Circle, Path } from 'react-native-svg'

import { cn } from '@libs/ui-core'
import { Icons, Text } from '@libs/ui-native'

import { useTheme } from '~/modules/common/hooks/use-theme'
import { ONBOARDING_DURATION, ONBOARDING_HOLD, ONBOARDING_LOOPS } from '~/modules/onboarding/pages'

/** Every animation is drawn on a square of this size; positions below are in its coordinates. */
export const ONBOARDING_CANVAS = 220

type Progress = SharedValue<number>

/**
 * Runs from 0 to 1 over the page's duration. Looping pages hold the last frame, then start again.
 * With reduced motion on, it stays at 1: the finished picture, without movement.
 */
const useProgress = (page: OnboardingPage): Progress => {
  const reducedMotion = useReducedMotion()
  const progress = useSharedValue(reducedMotion ? 1 : 0)

  useEffect(() => {
    if (reducedMotion) {
      progress.value = 1
      return
    }

    const run = withTiming(1, { duration: ONBOARDING_DURATION[page], easing: Easing.bezier(0.3, 0, 0, 1) })
    progress.value = 0
    progress.value = ONBOARDING_LOOPS[page]
      ? withRepeat(
          withSequence(run, withDelay(ONBOARDING_HOLD, withTiming(1, { duration: 0 })), withTiming(0, { duration: 0 })),
          -1
        )
      : run

    return () => cancelAnimation(progress)
  }, [page, progress, reducedMotion])

  return progress
}

/** `progress` mapped from the [start, end] part of the run onto [from, to]. */
const span = (progress: Progress, start: number, end: number, from: number, to: number) => {
  'worklet'
  return interpolate(progress.value, [start, end], [from, to], Extrapolation.CLAMP)
}

interface MovingProps {
  readonly progress: Progress
  readonly start?: number
  readonly end?: number
  readonly from: { x: number; y: number; rotate?: number; scale?: number; opacity?: number }
  readonly to: { x: number; y: number; rotate?: number; scale?: number; opacity?: number }
  readonly className?: string
  readonly children?: ReactNode
}

/** A piece that travels from one place on the canvas to another during part of the run. */
const Moving = ({ progress, start = 0, end = 1, from, to, className, children }: MovingProps) => {
  const style = useAnimatedStyle(() => ({
    opacity: span(progress, start, end, from.opacity ?? 1, to.opacity ?? 1),
    transform: [
      { translateX: span(progress, start, end, from.x, to.x) },
      { translateY: span(progress, start, end, from.y, to.y) },
      { rotate: `${span(progress, start, end, from.rotate ?? 0, to.rotate ?? 0)}deg` },
      { scale: span(progress, start, end, from.scale ?? 1, to.scale ?? 1) }
    ]
  }))

  return (
    <Animated.View className={cn('absolute top-0 left-0', className)} style={style}>
      {children}
    </Animated.View>
  )
}

/** A piece that stays put and fades in during part of the run (used to "light up" what is under it). */
const Appearing = ({
  progress,
  start,
  end,
  className,
  children
}: {
  readonly progress: Progress
  readonly start: number
  readonly end: number
  readonly className?: string
  readonly children?: ReactNode
}) => {
  const style = useAnimatedStyle(() => ({ opacity: span(progress, start, end, 0, 1) }))

  return (
    <Animated.View className={className} style={style}>
      {children}
    </Animated.View>
  )
}

const tile = 'items-center justify-center'

/** The brand mark's own colours (docs/brand/svg/mark-light.svg and mark-dark.svg), not theme tokens. */
const MARK_COLORS = {
  light: { body: '#56673A', ring: '#7C8E58', core: '#2B3420', dot: '#E4EAD2' },
  dark: { body: '#B4C38C', ring: '#7C8E58', core: '#2B3420', dot: '#F3F2EC' }
} as const

const BrandMark = () => {
  const { resolvedTheme } = useTheme()
  const colors = MARK_COLORS[resolvedTheme === 'dark' ? 'dark' : 'light']

  return (
    <Svg width={96} height={144} viewBox="0 0 8 12">
      <Path d="M0 1A1 1 0 0 1 1 0H4A4 4 0 0 1 4 8H3A1 1 0 0 0 2 9V11A1 1 0 0 1 0 11Z" fill={colors.body} />
      <Circle cx={3} cy={4} r={3} fill={colors.ring} />
      <Circle cx={2} cy={4} r={2} fill={colors.core} />
      <Circle cx={1} cy={4} r={1} fill={colors.dot} />
    </Svg>
  )
}

const BrandAnimation = ({ progress }: { progress: Progress }) => (
  <>
    <Moving
      progress={progress}
      from={{ x: 5, y: 5, scale: 0.55, opacity: 0.4 }}
      to={{ x: 5, y: 5, scale: 1, opacity: 1 }}
      className="bg-primary/10 size-[210px] rounded-full"
    />
    <Moving
      progress={progress}
      from={{ x: 35, y: 35, scale: 0.55, opacity: 0.4 }}
      to={{ x: 35, y: 35, scale: 1, opacity: 1 }}
      className="bg-primary/10 size-[150px] rounded-full"
    />
    <Moving
      progress={progress}
      end={0.8}
      from={{ x: 62, y: 38, scale: 0.7, opacity: 0.2 }}
      to={{ x: 62, y: 38, scale: 1, opacity: 1 }}
    >
      <BrandMark />
    </Moving>
  </>
)

const SAVED_ITEMS = [
  { Icon: Icons.Image, shade: 'bg-primary', from: { x: 20, y: -46, rotate: -14 }, to: { x: 48, y: 64 } },
  { Icon: Icons.Video, shade: 'bg-primary/70', from: { x: 82, y: -62, rotate: 6 }, to: { x: 82, y: 54 } },
  { Icon: Icons.FileText, shade: 'bg-primary', from: { x: 146, y: -42, rotate: 16 }, to: { x: 116, y: 64 } }
] as const

const SaveAnimation = ({ progress }: { progress: Progress }) => (
  <>
    {SAVED_ITEMS.map(({ Icon, shade, from, to }, index) => (
      <Moving
        key={index}
        progress={progress}
        start={index * 0.18}
        end={index * 0.18 + 0.45}
        from={{ ...from, opacity: 0 }}
        to={{ ...to, rotate: 0, opacity: 1 }}
        className={cn(tile, shade, 'size-14 rounded-2xl')}
      >
        <Icon size={24} className="text-primary-foreground" />
      </Moving>
    ))}
    <View className="bg-card border-border absolute top-[122px] left-[22px] h-[84px] w-44 items-center rounded-3xl border pt-4 shadow-lg">
      <View className="bg-foreground/15 h-1.5 w-24 rounded-full" />
    </View>
    <Moving
      progress={progress}
      start={0.82}
      end={1}
      from={{ x: 168, y: 170, scale: 0, opacity: 0 }}
      to={{ x: 168, y: 170, scale: 1, opacity: 1 }}
      className={cn(tile, 'bg-primary size-10 rounded-full')}
    >
      <Icons.Check size={20} className="text-primary-foreground" />
    </Moving>
  </>
)

const ORGANIZED_TILES = [
  { Icon: Icons.Image, dark: true, from: { x: 6, y: 44, rotate: -12 }, to: { x: 30, y: 30 } },
  { Icon: Icons.Video, dark: false, from: { x: 132, y: 6, rotate: 10 }, to: { x: 114, y: 30 } },
  { Icon: Icons.Music, dark: false, from: { x: 40, y: 134, rotate: 8 }, to: { x: 30, y: 114 } },
  { Icon: Icons.FileText, dark: true, from: { x: 126, y: 122, rotate: -16 }, to: { x: 114, y: 114 } }
] as const

const OrganizeAnimation = ({ progress }: { progress: Progress }) => (
  <>
    {ORGANIZED_TILES.map(({ Icon, dark, from, to }, index) => (
      <Moving
        key={index}
        progress={progress}
        start={0.1}
        end={0.7}
        from={from}
        to={{ ...to, rotate: 0 }}
        className={cn(tile, 'size-[76px] rounded-3xl', dark ? 'bg-primary' : 'bg-primary/25')}
      >
        <Icon size={32} className={dark ? 'text-primary-foreground' : 'text-primary'} />
      </Moving>
    ))}
    <Moving
      progress={progress}
      start={0.75}
      end={0.95}
      from={{ x: 150, y: 184, scale: 0.4, opacity: 0 }}
      to={{ x: 150, y: 184, scale: 1, opacity: 1 }}
      className="bg-card border-border flex-row items-center gap-1 rounded-full border px-2.5 py-1 shadow-md"
    >
      <Icons.Tag size={12} className="text-primary" />
      <Text className="text-foreground text-xs font-semibold">Kyoto</Text>
    </Moving>
  </>
)

const TEXT_LINES = [92, 100, 84, 100, 60] as const

const CreateAnimation = ({ progress }: { progress: Progress }) => (
  <>
    <View className="bg-card border-border absolute top-[26px] left-[34px] h-[172px] w-[140px] gap-[18px] rounded-3xl border px-5 pt-7 shadow-lg">
      {TEXT_LINES.map((width, index) => (
        <View key={index} className="bg-foreground/15 h-2 overflow-hidden rounded-full" style={{ width }}>
          <Appearing
            progress={progress}
            start={0.8 - index * 0.16}
            end={0.96 - index * 0.16}
            className="bg-primary h-2 rounded-full"
          />
        </View>
      ))}
    </View>
    <Moving
      progress={progress}
      from={{ x: 150, y: 160 }}
      to={{ x: 128, y: -2 }}
      className={cn(tile, 'bg-primary size-[68px] rounded-full shadow-lg')}
    >
      <Icons.Sparkles size={32} className="text-primary-foreground" />
    </Moving>
  </>
)

const PLATFORMS = [
  { Icon: Icons.Globe2, x: 84, y: 0 },
  { Icon: Icons.AtSign, x: 164, y: 124 },
  { Icon: Icons.Hash, x: 4, y: 124 }
] as const

const PublishAnimation = ({ progress }: { progress: Progress }) => (
  <>
    {PLATFORMS.map(({ Icon, x, y }, index) => {
      const start = 0.1 + index * 0.27
      return (
        <View key={index} className="absolute top-0 left-0">
          {[0.42, 0.62].map((along, dot) => (
            <View
              key={along}
              className="bg-foreground/15 absolute size-1.5 overflow-hidden rounded-full"
              style={{ left: 110 + (x + 26 - 110) * along - 3, top: 110 + (y + 26 - 110) * along - 3 }}
            >
              <Appearing
                progress={progress}
                start={start + dot * 0.06}
                end={start + dot * 0.06 + 0.08}
                className="bg-primary size-1.5"
              />
            </View>
          ))}
          <View
            className={cn(tile, 'bg-foreground/10 absolute size-[52px] overflow-hidden rounded-full')}
            style={{ left: x, top: y }}
          >
            <Icon size={24} className="text-muted-foreground" />
            <Appearing
              progress={progress}
              start={start + 0.14}
              end={start + 0.26}
              className="bg-background absolute inset-0"
            >
              <View className={cn(tile, 'bg-primary/25 flex-1')}>
                <Icon size={24} className="text-primary" />
              </View>
            </Appearing>
          </View>
        </View>
      )
    })}
    <View className={cn(tile, 'bg-primary absolute top-[68px] left-[68px] size-[84px] rounded-full shadow-lg')}>
      <Icons.SendHorizontal size={36} className="text-primary-foreground" />
    </View>
  </>
)

const ANIMATIONS: Record<OnboardingPage, (props: { progress: Progress }) => ReactNode> = {
  brand: BrandAnimation,
  save: SaveAnimation,
  organize: OrganizeAnimation,
  create: CreateAnimation,
  publish: PublishAnimation
}

/** The one animation of a welcome page. Decorative: the title and sentence beside it say the same. */
export const OnboardingAnimation = ({ page }: { readonly page: OnboardingPage }) => {
  const progress = useProgress(page)
  const Animation = ANIMATIONS[page]

  return (
    <View
      testID={`onboarding-animation-${page}`}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ width: ONBOARDING_CANVAS, height: ONBOARDING_CANVAS }}
    >
      <Animation progress={progress} />
    </View>
  )
}
