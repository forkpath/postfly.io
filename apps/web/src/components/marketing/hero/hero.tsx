import { lazy, Suspense, useCallback, useState } from 'react'
import { Link } from '@tanstack/react-router'

import { ArrowRight, Download } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import { Button } from '@libs/ui-web'

import { ClientOnly } from '~/components/client-only'
import { AuthLink } from '~/components/marketing/ui/auth-link'
import { Eyebrow } from '~/components/marketing/ui/section'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'
import { marketingPaths } from '~/constants/marketing/site'

import { HeroFallback } from './hero-fallback'

// three.js 只在浏览器里按需加载，不进入首屏与 SSR 包。
const HeroScene = lazy(() => import('./hero-scene'))

/* 首屏：标题与行动按钮在左，可交互的 3D 场景铺满背景 */
export function Hero() {
  const { t } = useSiteTranslation()
  const reduced = useReducedMotion()
  const [unavailable, setUnavailable] = useState(false)
  const onUnavailable = useCallback(() => setUnavailable(true), [])

  const rise = (delay: number) =>
    reduced
      ? {}
      : {
          initial: { opacity: 0, y: 20 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.7, delay, ease: [0.2, 0, 0, 1] as const }
        }

  return (
    <section className="relative isolate flex min-h-[100svh] w-full flex-col overflow-hidden">
      <div className="absolute inset-0 -z-10">
        {unavailable ? (
          <HeroFallback />
        ) : (
          <ClientOnly fallback={<HeroFallback className="opacity-60" />}>
            <Suspense fallback={<HeroFallback className="opacity-60" />}>
              <HeroScene onUnavailable={onUnavailable} />
            </Suspense>
          </ClientOnly>
        )}
      </div>
      {/* 文字一侧的柔光，保证标题在动画上清晰可读 */}
      <div
        className="from-background via-background/70 pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b via-45% to-transparent to-65% lg:from-background/85 lg:via-background/45 lg:bg-gradient-to-r lg:via-40% lg:to-100%"
        aria-hidden
      />

      <div className="pointer-events-none mx-auto flex w-full max-w-6xl flex-1 flex-col justify-start px-5 pt-28 pb-[46svh] md:px-8 lg:justify-center lg:pt-28 lg:pb-16">
        <div className="pointer-events-auto flex max-w-2xl flex-col items-start gap-6">
          <motion.div {...rise(0)}>
            <Eyebrow>{t('hero.eyebrow')}</Eyebrow>
          </motion.div>
          <motion.h1
            {...rise(0.08)}
            className="text-[44px] leading-[1.04] font-bold tracking-[-0.035em] text-balance sm:text-6xl lg:text-7xl"
          >
            {t('hero.titleLine1')}
            <br />
            <span className="text-primary">{t('hero.titleLine2')}</span>
          </motion.h1>
          <motion.p
            {...rise(0.16)}
            className="text-muted-foreground max-w-lg text-base leading-relaxed text-pretty md:text-lg"
          >
            {t('hero.subtitle')}
          </motion.p>
          <motion.div {...rise(0.24)} className="flex flex-wrap items-center gap-3">
            <Button asChild size="lg">
              <AuthLink to={marketingPaths.register}>
                {t('hero.primary')}
                <ArrowRight aria-hidden />
              </AuthLink>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to={marketingPaths.download}>
                <Download aria-hidden />
                {t('hero.secondary')}
              </Link>
            </Button>
          </motion.div>
          <motion.p {...rise(0.32)} className="text-muted-foreground text-sm">
            {t('hero.note')}
          </motion.p>
        </div>
      </div>

      {!unavailable && !reduced && (
        <p className="text-muted-foreground pointer-events-none absolute inset-x-0 bottom-6 hidden items-center justify-center gap-2 text-xs font-medium lg:flex">
          <span className="bg-primary size-1.5 animate-pulse rounded-full" aria-hidden />
          {t('hero.hint')}
        </p>
      )}
    </section>
  )
}
