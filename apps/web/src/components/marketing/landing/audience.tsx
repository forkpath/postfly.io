import { useState } from 'react'

import { Building2, Check, User, Users, X } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

import { cn } from '@libs/ui-core'

import { Section, SectionHeading } from '~/components/marketing/ui/section'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'

const PERSONAS = [
  { id: 'solo', icon: User },
  { id: 'studio', icon: Users },
  { id: 'team', icon: Building2 }
] as const
const POINTS = ['a', 'b', 'c'] as const

/* 目标人群：想做社媒起号的个人与团队。切换人群，对比「现在」与「用上 Postfly」 */
export function Audience() {
  const { t } = useSiteTranslation()
  const reduced = useReducedMotion()
  const [persona, setPersona] = useState<(typeof PERSONAS)[number]['id']>('solo')
  const base = `audience.personas.${persona}`

  return (
    <Section id="audience">
      <SectionHeading eyebrow={t('audience.eyebrow')} title={t('audience.title')} subtitle={t('audience.subtitle')} />

      <div
        role="tablist"
        aria-label={t('audience.eyebrow')}
        className="glass-thin mx-auto mt-10 flex w-fit max-w-full gap-1 overflow-x-auto rounded-full p-1"
      >
        {PERSONAS.map(item => {
          const selected = item.id === persona
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`persona-tab-${item.id}`}
              aria-selected={selected}
              aria-controls="persona-panel"
              onClick={() => setPersona(item.id)}
              className={cn(
                'relative flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap transition-colors',
                selected ? 'text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {selected && (
                <motion.span
                  layoutId="persona-pill"
                  className="bg-primary shadow-primary-glow absolute inset-0 rounded-full"
                />
              )}
              <item.icon className="relative size-4" aria-hidden />
              <span className="relative">{t(`audience.personas.${item.id}.tab`)}</span>
            </button>
          )
        })}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={persona}
          id="persona-panel"
          role="tabpanel"
          aria-labelledby={`persona-tab-${persona}`}
          initial={reduced ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduced ? undefined : { opacity: 0, y: -8 }}
          transition={{ duration: 0.25 }}
          className="mt-8 grid gap-4 lg:grid-cols-[1fr_1fr_0.7fr]"
        >
          <div className="glass-thin flex flex-col gap-5 rounded-lg p-6 md:p-8">
            <span className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
              {t('audience.painLabel')}
            </span>
            <h3 className="text-xl font-semibold tracking-tight">{t(`${base}.headline`)}</h3>
            <ul className="flex flex-col gap-3">
              {POINTS.map(point => (
                <li key={point} className="text-muted-foreground flex items-start gap-3 text-[15px]">
                  <span className="bg-foreground/8 mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full">
                    <X className="size-3" aria-hidden />
                  </span>
                  {t(`${base}.pain.${point}`)}
                </li>
              ))}
            </ul>
          </div>
          <div className="glass flex flex-col gap-5 rounded-lg p-6 md:p-8">
            <span className="text-primary text-xs font-semibold tracking-wide uppercase">{t('audience.fixLabel')}</span>
            <ul className="flex flex-col gap-4">
              {POINTS.map(point => (
                <li key={point} className="flex items-start gap-3 text-[15px] font-medium">
                  <span className="bg-primary text-primary-foreground mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full">
                    <Check className="size-3" aria-hidden />
                  </span>
                  {t(`${base}.fix.${point}`)}
                </li>
              ))}
            </ul>
          </div>
          <div className="bg-primary text-primary-foreground shadow-primary-glow flex flex-col justify-end gap-2 rounded-lg p-6 md:p-8">
            <span className="text-5xl font-bold tracking-tight">{t(`${base}.metricValue`)}</span>
            <span className="text-sm opacity-85">{t(`${base}.metricLabel`)}</span>
          </div>
        </motion.div>
      </AnimatePresence>
    </Section>
  )
}
