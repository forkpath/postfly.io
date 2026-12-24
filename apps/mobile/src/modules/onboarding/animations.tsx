import type { ReactNode } from 'react'
import type { Motion } from '~/modules/onboarding/loop'
import type { OnboardingPage } from '~/modules/onboarding/pages'
import type { SharedValue } from 'react-native-reanimated'

import { useEffect } from 'react'

import { View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming
} from 'react-native-reanimated'
import Svg, { Circle, Path } from 'react-native-svg'

import { cn } from '@libs/ui-core'
import { Icons, Text } from '@libs/ui-native'

import { useTheme } from '~/modules/common/hooks/use-theme'
import {
  BRAND_BREATH,
  CREATE_MOTION,
  frame,
  ORGANIZE_MOTION,
  PUBLISH_MOTION,
  sample,
  SAVE_MOTION
} from '~/modules/onboarding/loop'
import { ONBOARDING_BREATH, ONBOARDING_DURATION, ONBOARDING_REST } from '~/modules/onboarding/pages'

/** Every animation is drawn on a square of this size; positions below are in its coordinates. */
export const ONBOARDING_CANVAS = 220

type Clock = SharedValue<number>

/**
 * A clock that runs from 0 to 1 at a steady pace and starts again, for a loop whose last frame is
 * its first (see `loop.ts`). With reduced motion on, it stands still at `rest`.
 */
const useLoop = (duration: number, rest: number, delay = 0): Clock => {
  const reducedMotion = useReducedMotion()
  const clock = useSharedValue(reducedMotion ? rest : 0)

  useEffect(() => {
    if (reducedMotion) {
      clock.value = rest
      return
    }

    clock.value = 0
    clock.value = withDelay(delay, withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1))

    return () => cancelAnimation(clock)
  }, [clock, delay, duration, reducedMotion, rest])

  return clock
}

/** Runs once from 0 to 1 and stays there: the brand page's entrance. */
const useEntrance = (duration: number): Clock => {
  const reducedMotion = useReducedMotion()
  const clock = useSharedValue(reducedMotion ? 1 : 0)

  useEffect(() => {
    if (reducedMotion) {
      clock.value = 1
      return
    }

    clock.value = 0
    clock.value = withTiming(1, { duration, easing: Easing.bezier(0.2, 0, 0, 1) })

    return () => cancelAnimation(clock)
  }, [clock, duration, reducedMotion])

  return clock
}

interface PieceProps {
  readonly clock: Clock
  readonly motion: Motion
  /** Leave the piece where the layout puts it and only fade it (used to "light up" what is under it). */
  readonly inPlace?: boolean
  readonly className?: string
  readonly children?: ReactNode
}

/** One piece of an animation, following its keyframes over the loop. */
const Piece = ({ clock, motion, inPlace = false, className, children }: PieceProps) => {
  const style = useAnimatedStyle(() => {
    const now = frame(motion, clock.value)
    return {
      opacity: now.opacity,
      transform: [{ translateX: now.x }, { translateY: now.y }, { rotate: `${now.rotate}deg` }, { scale: now.scale }]
    }
  })

  return (
    <Animated.View className={cn(!inPlace && 'absolute top-0 left-0', className)} style={style}>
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

const RINGS = [
  { inset: 5, size: 'size-[210px]' },
  { inset: 35, size: 'size-[150px]' }
] as const

/** Grows in with the entrance, then keeps breathing slowly for as long as the page is shown. */
const Ring = ({ entrance, breath, inset, size }: { entrance: Clock; breath: Clock; inset: number; size: string }) => {
  const style = useAnimatedStyle(() => ({
    opacity: 0.4 + 0.6 * entrance.value,
    transform: [{ scale: (0.55 + 0.45 * entrance.value) * sample(BRAND_BREATH, breath.value, 1) }]
  }))

  return (
    <Animated.View
      className={cn('bg-primary/10 absolute rounded-full', size)}
      style={[{ top: inset, left: inset }, style]}
    />
  )
}

const BrandAnimation = () => {
  const entrance = useEntrance(ONBOARDING_DURATION.brand)
  const breath = useLoop(ONBOARDING_BREATH, 0, ONBOARDING_DURATION.brand)
  const mark = useAnimatedStyle(() => ({
    opacity: 0.2 + 0.8 * Math.min(1, entrance.value / 0.8),
    transform: [{ scale: 0.7 + 0.3 * Math.min(1, entrance.value / 0.8) }]
  }))

  return (
    <>
      {RINGS.map(ring => (
        <Ring key={ring.inset} entrance={entrance} breath={breath} {...ring} />
      ))}
      <Animated.View className="absolute top-[38px] left-[62px]" style={mark}>
        <BrandMark />
      </Animated.View>
    </>
  )
}

const SAVED_ITEMS = [
  { Icon: Icons.Image, shade: 'bg-primary' },
  { Icon: Icons.Video, shade: 'bg-primary/70' },
  { Icon: Icons.FileText, shade: 'bg-primary' }
] as const

const SaveAnimation = ({ clock }: { clock: Clock }) => (
  <>
    {SAVE_MOTION.drops.map((set, generation) =>
      set.map((motion, index) => {
        const { Icon, shade } = SAVED_ITEMS[index % SAVED_ITEMS.length] ?? SAVED_ITEMS[0]
        return (
          <Piece
            key={`${generation}-${index}`}
            clock={clock}
            motion={motion}
            className={cn(tile, shade, 'size-14 rounded-2xl')}
          >
            <Icon size={24} className="text-primary-foreground" />
          </Piece>
        )
      })
    )}
    {/* Drawn over the things that sink, so they disappear into it. It never moves. */}
    <View className="bg-card border-border absolute top-[122px] left-[22px] h-[84px] w-44 items-center rounded-3xl border pt-4 shadow-lg">
      <View className="bg-foreground/15 h-1.5 w-24 rounded-full" />
    </View>
    {SAVE_MOTION.ticks.map((motion, generation) => (
      <Piece key={generation} clock={clock} motion={motion} className={cn(tile, 'bg-primary size-10 rounded-full')}>
        <Icons.Check size={20} className="text-primary-foreground" />
      </Piece>
    ))}
  </>
)

const ORGANIZED_TILES = [
  { Icon: Icons.Image, dark: true },
  { Icon: Icons.Video, dark: false },
  { Icon: Icons.Music, dark: false },
  { Icon: Icons.FileText, dark: true }
] as const

const OrganizeAnimation = ({ clock }: { clock: Clock }) => (
  <>
    {ORGANIZE_MOTION.tiles.map((motion, index) => {
      const { Icon, dark } = ORGANIZED_TILES[index % ORGANIZED_TILES.length] ?? ORGANIZED_TILES[0]
      return (
        <Piece
          key={index}
          clock={clock}
          motion={motion}
          className={cn(tile, 'size-[76px] rounded-3xl', dark ? 'bg-primary' : 'bg-primary/25')}
        >
          <Icon size={32} className={dark ? 'text-primary-foreground' : 'text-primary'} />
        </Piece>
      )
    })}
    <Piece
      clock={clock}
      motion={ORGANIZE_MOTION.tag}
      className="bg-card border-border flex-row items-center gap-1 rounded-full border px-2.5 py-1 shadow-md"
    >
      <Icons.Tag size={12} className="text-primary" />
      <Text className="text-foreground text-xs font-semibold">Kyoto</Text>
    </Piece>
  </>
)

const TEXT_LINES = [92, 100, 84, 100, 60] as const

const CreateAnimation = ({ clock }: { clock: Clock }) => (
  <>
    <View className="bg-card border-border absolute top-[26px] left-[34px] h-[172px] w-[140px] gap-[18px] rounded-3xl border px-5 pt-7 shadow-lg">
      {CREATE_MOTION.lines.map((motion, index) => (
        <View
          key={index}
          className="bg-foreground/15 h-2 overflow-hidden rounded-full"
          style={{ width: TEXT_LINES[index % TEXT_LINES.length] }}
        >
          <Piece inPlace clock={clock} motion={motion} className="bg-primary h-2 rounded-full" />
        </View>
      ))}
    </View>
    <Piece
      clock={clock}
      motion={CREATE_MOTION.spark}
      className={cn(tile, 'bg-primary size-[68px] rounded-full shadow-lg')}
    >
      <Icons.Sparkles size={32} className="text-primary-foreground" />
    </Piece>
  </>
)

const PLATFORMS = [
  { Icon: Icons.Globe2, x: 84, y: 0 },
  { Icon: Icons.AtSign, x: 164, y: 124 },
  { Icon: Icons.Hash, x: 4, y: 124 }
] as const
/** How far along the way from the centre to a channel each of its two dots sits. */
const DOTS_ALONG = [0.42, 0.62] as const

const PublishAnimation = ({ clock }: { clock: Clock }) => (
  <>
    {PUBLISH_MOTION.map(({ channel, dots }, index) => {
      const { Icon, x, y } = PLATFORMS[index % PLATFORMS.length] ?? PLATFORMS[0]
      return (
        <View key={index} className="absolute top-0 left-0">
          {dots.map((motion, dot) => {
            const along = DOTS_ALONG[dot % DOTS_ALONG.length] ?? DOTS_ALONG[0]
            return (
              <View
                key={dot}
                className="bg-foreground/15 absolute size-1.5 overflow-hidden rounded-full"
                style={{ left: 110 + (x + 26 - 110) * along - 3, top: 110 + (y + 26 - 110) * along - 3 }}
              >
                <Piece inPlace clock={clock} motion={motion} className="bg-primary size-1.5" />
              </View>
            )
          })}
          <View
            className={cn(tile, 'bg-foreground/10 absolute size-[52px] overflow-hidden rounded-full')}
            style={{ left: x, top: y }}
          >
            <Icon size={24} className="text-muted-foreground" />
            <Piece inPlace clock={clock} motion={channel} className="bg-background absolute inset-0">
              <View className={cn(tile, 'bg-primary/25 flex-1')}>
                <Icon size={24} className="text-primary" />
              </View>
            </Piece>
          </View>
        </View>
      )
    })}
    <View className={cn(tile, 'bg-primary absolute top-[68px] left-[68px] size-[84px] rounded-full shadow-lg')}>
      <Icons.SendHorizontal size={36} className="text-primary-foreground" />
    </View>
  </>
)

const LOOPING = {
  save: SaveAnimation,
  organize: OrganizeAnimation,
  create: CreateAnimation,
  publish: PublishAnimation
} as const

const Looping = ({ page }: { page: keyof typeof LOOPING }) => {
  const clock = useLoop(ONBOARDING_DURATION[page], ONBOARDING_REST[page])
  const Animation = LOOPING[page]
  return <Animation clock={clock} />
}

/** The one animation of a welcome page. Decorative: the title and sentence beside it say the same. */
export const OnboardingAnimation = ({ page }: { readonly page: OnboardingPage }) => (
  <View
    testID={`onboarding-animation-${page}`}
    accessible={false}
    importantForAccessibility="no-hide-descendants"
    accessibilityElementsHidden
    style={{ width: ONBOARDING_CANVAS, height: ONBOARDING_CANVAS }}
  >
    {page === 'brand' ? <BrandAnimation /> : <Looping page={page} />}
  </View>
)
