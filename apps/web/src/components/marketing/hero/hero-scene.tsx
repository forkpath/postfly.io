import type { AnchorId, HeroSceneHandle } from './create-hero-scene'
import type { LucideIcon } from 'lucide-react'

import { useEffect, useRef } from 'react'

import { CalendarClock, Camera, Puzzle, Radar, Share2, Smartphone, Upload } from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import { useTheme } from 'next-themes'

import { cn } from '@libs/ui-core'

import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'

import { createHeroScene } from './create-hero-scene'

const LABELS: readonly {
  id: AnchorId
  key: string
  icon?: LucideIcon
  side: 'source' | 'channel'
  wideOnly?: boolean
}[] = [
  { id: 'extension', key: 'hero.sources.extension', icon: Puzzle, side: 'source' },
  { id: 'share', key: 'hero.sources.share', icon: Share2, side: 'source', wideOnly: true },
  { id: 'camera', key: 'hero.sources.camera', icon: Camera, side: 'source' },
  { id: 'upload', key: 'hero.sources.upload', icon: Upload, side: 'source', wideOnly: true },
  { id: 'tracked', key: 'hero.sources.tracked', icon: Radar, side: 'source', wideOnly: true },
  { id: 'x', key: 'hero.channels.x', side: 'channel' },
  { id: 'xhs', key: 'hero.channels.xhs', side: 'channel' },
  { id: 'scheduled', key: 'hero.channels.scheduled', icon: CalendarClock, side: 'channel', wideOnly: true },
  { id: 'kit', key: 'hero.channels.kit', icon: Smartphone, side: 'channel', wideOnly: true }
]

/* Hero 的 WebGL 场景：细流汇入玻璃 Logo 的隧道，再化作飞瀑倾泻而出。按住画面「开闸」。 */
export default function HeroScene({ onUnavailable }: { onUnavailable: () => void }) {
  const { t } = useSiteTranslation()
  const { resolvedTheme } = useTheme()
  const reducedMotion = useReducedMotion() ?? false
  const container = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const labels = useRef(new Map<AnchorId, HTMLSpanElement>())
  const handle = useRef<HeroSceneHandle | null>(null)

  useEffect(() => {
    if (!container.current || !canvas.current) return
    try {
      handle.current = createHeroScene({
        canvas: canvas.current,
        container: container.current,
        dark: resolvedTheme === 'dark',
        reducedMotion,
        onAnchors: positions => {
          for (const [id, element] of labels.current) {
            const position = positions[id]
            element.style.opacity = position.visible ? '1' : '0'
            element.style.transform = `translate3d(${position.x.toFixed(1)}px, ${position.y.toFixed(1)}px, 0) translate(-50%, -50%)`
          }
        }
      })
    } catch {
      // 浏览器不支持 WebGL 或被禁用：改用静态插画。
      onUnavailable()
      return
    }
    container.current.dataset['ready'] = 'true'
    return () => {
      handle.current?.dispose()
      handle.current = null
    }
  }, [resolvedTheme, reducedMotion, onUnavailable])

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      handle.current?.setPointer(
        (event.clientX / window.innerWidth) * 2 - 1,
        (event.clientY / window.innerHeight) * 2 - 1
      )
    }
    const release = () => handle.current?.setSurge(false)
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
    }
  }, [])

  return (
    <div
      ref={container}
      data-testid="hero-scene"
      role="img"
      aria-label={t('hero.sceneLabel')}
      onPointerDown={() => handle.current?.setSurge(true)}
      className="absolute inset-0 touch-pan-y select-none"
    >
      <canvas ref={canvas} className="size-full" aria-hidden />
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        {LABELS.map(label => (
          <span
            key={label.id}
            ref={element => {
              if (element) labels.current.set(label.id, element)
              else labels.current.delete(label.id)
            }}
            className={cn(
              'absolute top-0 left-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold whitespace-nowrap opacity-0 transition-opacity duration-300 will-change-transform',
              label.side === 'source'
                ? 'glass-thin text-foreground/80'
                : 'bg-primary text-primary-foreground shadow-primary-glow',
              label.wideOnly ? 'hidden lg:inline-flex' : 'hidden sm:inline-flex'
            )}
          >
            {label.icon && <label.icon className="size-3.5" />}
            {t(label.key)}
          </span>
        ))}
      </div>
    </div>
  )
}
