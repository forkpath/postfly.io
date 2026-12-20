import type { LucideIcon } from 'lucide-react'

import { BellRing, CalendarClock, Filter, Send, Smartphone, Sparkles, UserCheck } from 'lucide-react'

import { cn } from '@libs/ui-core'

import { Reveal } from '~/components/marketing/ui/reveal'
import { Section, SectionHeading } from '~/components/marketing/ui/section'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'

const CHAIN: readonly { id: string; icon: LucideIcon }[] = [
  { id: 'trigger', icon: CalendarClock },
  { id: 'filter', icon: Filter },
  { id: 'caption', icon: Sparkles },
  { id: 'approve', icon: UserCheck }
]
const ACTIONS: readonly { id: string; icon: LucideIcon }[] = [
  { id: 'x', icon: Send },
  { id: 'xhs', icon: Smartphone }
]

function Node({ id, icon: Icon, index }: { id: string; icon: LucideIcon; index: number }) {
  const { t } = useSiteTranslation()
  return (
    <div
      className="mk-node glass-strong flex items-center gap-3 rounded-md p-3"
      style={{ animationDelay: `${index * 1.1}s` }}
    >
      <span className="bg-primary/12 text-primary flex size-9 shrink-0 items-center justify-center rounded-full">
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-muted-foreground text-[11px] font-semibold tracking-wide uppercase">
          {t(`automation.nodes.${id}.kind`)}
        </span>
        <span className="truncate text-sm font-semibold">{t(`automation.nodes.${id}.title`)}</span>
      </span>
    </div>
  )
}

function Wire({ className }: { className?: string }) {
  return (
    <span
      className={cn('bg-primary/25 relative mx-auto block h-5 w-0.5 overflow-hidden rounded-full', className)}
      aria-hidden
    >
      <span className="mk-wire bg-primary absolute inset-x-0 top-0 h-2 rounded-full" />
    </span>
  )
}

/* 自动化：左侧是工作流画布示意，右侧是「动态」监听提醒与回复草稿 */
export function Automation() {
  const { t } = useSiteTranslation()
  return (
    <Section id="automation">
      <SectionHeading
        eyebrow={t('automation.eyebrow')}
        title={t('automation.title')}
        subtitle={t('automation.subtitle')}
      />
      <div className="mt-14 grid gap-4 lg:grid-cols-2">
        <Reveal className="glass mk-grid relative flex flex-col rounded-lg p-6 md:p-8">
          <span className="glass-thin text-primary mb-5 flex w-fit items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold">
            <span className="bg-primary size-1.5 animate-pulse rounded-full" aria-hidden />
            {t('automation.running')}
          </span>
          <div className="mx-auto flex w-full max-w-sm flex-col">
            {CHAIN.map((node, index) => (
              <div key={node.id}>
                <Node {...node} index={index} />
                <Wire />
              </div>
            ))}
            <div className="grid grid-cols-2 gap-3">
              {ACTIONS.map((node, index) => (
                <Node key={node.id} {...node} index={CHAIN.length + index * 0.3} />
              ))}
            </div>
          </div>
        </Reveal>

        <Reveal delay={0.1} className="glass flex flex-col gap-5 rounded-lg p-6 md:p-8">
          <span className="text-primary flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
            <BellRing className="size-4" aria-hidden />
            {t('automation.radar.label')}
          </span>
          <h3 className="text-2xl font-bold tracking-tight">{t('automation.radar.title')}</h3>
          <p className="text-muted-foreground text-[15px] leading-relaxed">{t('automation.radar.body')}</p>
          <div className="mt-auto flex flex-col gap-3" aria-hidden>
            <div className="glass-strong flex items-start gap-3 rounded-md p-4">
              <span className="bg-primary text-primary-foreground flex size-9 shrink-0 items-center justify-center rounded-full">
                <BellRing className="size-4" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate text-sm font-semibold">{t('automation.radar.alertTitle')}</span>
                  <span className="text-muted-foreground shrink-0 text-xs">{t('automation.radar.alertTime')}</span>
                </div>
                <span className="text-muted-foreground text-sm">{t('automation.radar.alertBody')}</span>
              </div>
            </div>
            <span className="text-muted-foreground flex items-center gap-1.5 px-1 text-xs font-semibold">
              <Sparkles className="text-primary size-3.5" />
              {t('automation.radar.draftLabel')}
            </span>
            {(['draftA', 'draftB'] as const).map((draft, index) => (
              <div
                key={draft}
                className={cn(
                  'rounded-md p-3.5 text-sm',
                  index === 0 ? 'border-primary/50 bg-primary/8 border' : 'glass-thin'
                )}
              >
                {t(`automation.radar.${draft}`)}
              </div>
            ))}
            <span className="bg-primary text-primary-foreground shadow-primary-glow flex h-10 w-fit items-center gap-2 rounded-full px-5 text-sm font-semibold">
              <Send className="size-4" />
              {t('automation.radar.replyCta')}
            </span>
          </div>
        </Reveal>
      </div>
    </Section>
  )
}
