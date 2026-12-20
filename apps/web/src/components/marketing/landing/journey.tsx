import type { PointerEvent } from 'react'
import type { LucideIcon } from 'lucide-react'

import { useEffect, useState } from 'react'

import { Check, Globe, Monitor, Pause, Play, Puzzle, Smartphone, Workflow } from 'lucide-react'
import { motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react'

import { cn } from '@libs/ui-core'

import { Section, SectionHeading } from '~/components/marketing/ui/section'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'

import { DesktopScreen, ExtensionScreen, PhoneFrame, PhoneScreen, WebScreen, WindowFrame } from './journey-screens'

const DEVICES = ['extension', 'mobile', 'web', 'desktop'] as const
type Device = (typeof DEVICES)[number]

const FIRST_STEP = { id: 'spot', device: 'extension', icon: Puzzle } as const

export const JOURNEY_STEPS: readonly { id: string; device: Device; icon: LucideIcon }[] = [
  FIRST_STEP,
  { id: 'catch', device: 'mobile', icon: Smartphone },
  { id: 'shape', device: 'web', icon: Globe },
  { id: 'power', device: 'desktop', icon: Monitor },
  { id: 'ship', device: 'mobile', icon: Workflow }
]

const STEP_MS = 5200

/* 多端协作演示：一条灵感依次经过插件、手机、Web、桌面端，最后由工作流发出。设备排在一个可倾斜的 3D 舞台上。 */
export function Journey() {
  const { t } = useSiteTranslation()
  const reduced = useReducedMotion() ?? false
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [hovered, setHovered] = useState(false)
  const step = JOURNEY_STEPS[index] ?? FIRST_STEP
  const activeDevice = DEVICES.indexOf(step.device)
  const running = playing && !hovered && !reduced

  useEffect(() => {
    if (!running) return
    const timer = window.setTimeout(() => setIndex(value => (value + 1) % JOURNEY_STEPS.length), STEP_MS)
    return () => window.clearTimeout(timer)
  }, [running, index])

  const tiltX = useSpring(useMotionValue(0), { stiffness: 120, damping: 18 })
  const tiltY = useSpring(useMotionValue(0), { stiffness: 120, damping: 18 })
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (reduced) return
    const box = event.currentTarget.getBoundingClientRect()
    tiltY.set(((event.clientX - box.left) / box.width - 0.5) * 14)
    tiltX.set(-((event.clientY - box.top) / box.height - 0.5) * 10)
  }
  const onPointerLeave = () => {
    tiltX.set(0)
    tiltY.set(0)
  }

  const screens: Record<Device, React.ReactNode> = {
    extension: (
      <WindowFrame url="x.com/minapark" className="h-[270px] w-[400px]">
        <ExtensionScreen active={step.id === 'spot'} />
      </WindowFrame>
    ),
    mobile: (
      <PhoneFrame className="h-[330px] w-[168px]">
        <PhoneScreen mode={step.id === 'catch' ? 'catch' : step.id === 'ship' ? 'ship' : 'idle'} />
      </PhoneFrame>
    ),
    web: (
      <WindowFrame url="postfly.io/library" className="h-[270px] w-[400px]">
        <WebScreen active={step.id === 'shape'} />
      </WindowFrame>
    ),
    desktop: (
      <WindowFrame className="h-[270px] w-[400px]">
        <DesktopScreen active={step.id === 'power'} />
      </WindowFrame>
    )
  }

  return (
    <Section id="journey">
      <SectionHeading eyebrow={t('journey.eyebrow')} title={t('journey.title')} subtitle={t('journey.subtitle')} />

      <div
        className="mt-14 grid items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
      >
        <ol className="flex flex-col gap-2">
          {JOURNEY_STEPS.map((item, position) => {
            const active = position === index
            return (
              <li key={item.id}>
                <button
                  type="button"
                  aria-current={active ? 'step' : undefined}
                  onClick={() => setIndex(position)}
                  className={cn(
                    'relative flex w-full cursor-pointer gap-4 overflow-hidden rounded-lg p-4 text-left transition-colors',
                    active ? 'glass' : 'hover:bg-foreground/5 border border-transparent'
                  )}
                >
                  <span
                    className={cn(
                      'flex size-10 shrink-0 items-center justify-center rounded-full transition-colors',
                      active
                        ? 'bg-primary text-primary-foreground shadow-primary-glow'
                        : 'bg-foreground/8 text-muted-foreground'
                    )}
                  >
                    <item.icon className="size-[18px]" aria-hidden />
                  </span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="text-muted-foreground text-xs font-semibold">
                      {t(`journey.steps.${item.id}.client`)}
                    </span>
                    <span className="text-[17px] font-semibold tracking-tight">
                      {t(`journey.steps.${item.id}.title`)}
                    </span>
                    {active && (
                      <motion.span
                        initial={reduced ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3 }}
                        className="flex flex-col gap-3 pt-1"
                      >
                        <span className="text-muted-foreground text-sm leading-relaxed">
                          {t(`journey.steps.${item.id}.body`)}
                        </span>
                        <span className="flex flex-col gap-1.5">
                          {(['a', 'b', 'c'] as const).map(feature => (
                            <span key={feature} className="flex items-start gap-2 text-sm">
                              <Check className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />
                              {t(`journey.steps.${item.id}.features.${feature}`)}
                            </span>
                          ))}
                        </span>
                      </motion.span>
                    )}
                  </span>
                  {active && running && (
                    <motion.span
                      key={`${item.id}-progress`}
                      className="bg-primary absolute bottom-0 left-0 h-0.5"
                      initial={{ width: '0%' }}
                      animate={{ width: '100%' }}
                      transition={{ duration: STEP_MS / 1000, ease: 'linear' }}
                      aria-hidden
                    />
                  )}
                </button>
              </li>
            )
          })}
        </ol>

        <div className="flex flex-col items-center gap-6">
          <div
            className="relative h-[380px] w-full touch-pan-y [perspective:1400px]"
            onPointerMove={onPointerMove}
            onPointerLeave={onPointerLeave}
            data-testid="journey-stage"
            aria-hidden
          >
            <motion.div
              className="absolute inset-0 [transform-style:preserve-3d]"
              style={{ rotateX: tiltX, rotateY: tiltY }}
            >
              {DEVICES.map((device, position) => {
                const offset = position - activeDevice
                const distance = Math.abs(offset)
                return (
                  <motion.div
                    key={device}
                    className="absolute top-1/2 left-1/2 [transform-style:preserve-3d]"
                    initial={false}
                    animate={{
                      x: `calc(-50% + ${offset * 150}px)`,
                      y: '-50%',
                      z: -distance * 260,
                      rotateY: -offset * 32,
                      opacity: distance > 2 ? 0 : 1 - distance * 0.28
                    }}
                    transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 90, damping: 18 }}
                    style={{ zIndex: 10 - distance }}
                  >
                    {screens[device]}
                  </motion.div>
                )
              })}
            </motion.div>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setPlaying(value => !value)}
              aria-label={playing ? t('journey.pause') : t('journey.play')}
              className="glass-thin hover:bg-foreground/5 flex size-9 cursor-pointer items-center justify-center rounded-full"
            >
              {playing ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
            </button>
            <div className="flex items-center gap-1.5" aria-hidden>
              {JOURNEY_STEPS.map((item, position) => (
                <span
                  key={item.id}
                  className={cn(
                    'h-1.5 rounded-full transition-all duration-300',
                    position === index ? 'bg-primary w-6' : 'bg-foreground/20 w-1.5'
                  )}
                />
              ))}
            </div>
            <span className="text-muted-foreground text-xs font-medium" aria-live="polite">
              {t('journey.stepLabel', { current: index + 1, total: JOURNEY_STEPS.length })}
            </span>
          </div>
        </div>
      </div>
    </Section>
  )
}
