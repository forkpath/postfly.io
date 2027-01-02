import type { ReactNode } from 'react'

import { AudioLines, Captions, Cpu, ImagePlus, Mic, PenLine } from 'lucide-react'

import { cn } from '@libs/ui-core'

import { Reveal } from '~/components/marketing/ui/reveal'
import { Section, SectionHeading } from '~/components/marketing/ui/section'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'

import { Thumb } from './journey-screens'

const BARS = [0.35, 0.6, 0.9, 0.5, 1, 0.7, 0.45, 0.85, 0.6, 0.4, 0.75, 0.5, 0.95, 0.65, 0.3, 0.8]
const MODELS = ['Claude', 'GPT', 'Gemini', 'Llama', 'Mistral', 'Qwen']

function Card({
  icon: Icon,
  title,
  body,
  className,
  children,
  delay
}: {
  icon: typeof Cpu
  title: string
  body: string
  className?: string
  children?: ReactNode
  delay: number
}) {
  return (
    <Reveal delay={delay} className={cn('glass group flex flex-col gap-4 overflow-hidden rounded-lg p-6', className)}>
      <div className="flex items-center gap-3">
        <span className="bg-primary/12 text-primary flex size-10 items-center justify-center rounded-full">
          <Icon className="size-5" aria-hidden />
        </span>
        <h3 className="text-[17px] font-semibold tracking-tight">{title}</h3>
      </div>
      <p className="text-muted-foreground text-sm leading-relaxed">{body}</p>
      {children && (
        <div className="mt-auto pt-2" aria-hidden>
          {children}
        </div>
      )}
    </Reveal>
  )
}

function Waveform({ split }: { split?: boolean }) {
  return (
    <div className="flex h-14 items-center gap-1">
      {BARS.map((level, index) => (
        <span
          key={index}
          className={cn(
            'mk-wave w-1.5 rounded-full',
            split && index >= BARS.length / 2 ? 'bg-wall-3' : 'bg-primary/70'
          )}
          style={{ height: `${level * 100}%`, animationDelay: `${index * 90}ms` }}
        />
      ))}
    </div>
  )
}

/* AI 二次创作能力一览（Bento 布局，每格带一个小动效） */
export function AiBento() {
  const { t } = useSiteTranslation()
  const card = (id: string) => ({ title: t(`ai.cards.${id}.title`), body: t(`ai.cards.${id}.body`) })
  return (
    <Section id="ai">
      <SectionHeading eyebrow={t('ai.eyebrow')} title={t('ai.title')} subtitle={t('ai.subtitle')} />
      <div className="mt-14 grid gap-4 md:grid-cols-6">
        <Card icon={Captions} {...card('subtitles')} className="md:col-span-4" delay={0}>
          <Thumb className="flex h-40 items-end justify-center rounded-md p-4">
            <span className="glass-on-media mk-caption relative rounded-md px-3 py-1.5 text-sm font-medium">
              {t('ai.cards.subtitles.sample')}
            </span>
          </Thumb>
        </Card>
        <Card icon={AudioLines} {...card('dubbing')} className="md:col-span-2" delay={0.08}>
          <Waveform split />
        </Card>
        <Card icon={ImagePlus} {...card('image')} className="md:col-span-2" delay={0}>
          <div className="relative h-32 overflow-hidden rounded-md">
            <Thumb className="absolute inset-0 rounded-none" />
            <div className="mk-wipe absolute inset-y-0 left-0 overflow-hidden border-r-2 border-white/80">
              <div className="from-wall-2 to-primary/50 absolute inset-y-0 left-0 w-[400px] bg-gradient-to-tr">
                <div className="bg-primary/60 absolute -bottom-6 left-10 size-24 rounded-full" />
              </div>
            </div>
            <span className="glass-on-media absolute bottom-2 left-2 rounded-full px-2 py-0.5 text-[10px]">
              {t('ai.cards.image.after')}
            </span>
            <span className="glass-on-media absolute right-2 bottom-2 rounded-full px-2 py-0.5 text-[10px]">
              {t('ai.cards.image.before')}
            </span>
          </div>
        </Card>
        <Card icon={Mic} {...card('speech')} className="md:col-span-2" delay={0.08}>
          <div className="flex items-center gap-3">
            <Waveform />
            <div className="flex flex-1 flex-col gap-1.5">
              <span className="bg-foreground/15 h-1.5 w-full rounded-full" />
              <span className="bg-foreground/15 h-1.5 w-4/5 rounded-full" />
              <span className="bg-foreground/15 h-1.5 w-3/5 rounded-full" />
            </div>
          </div>
        </Card>
        <Card icon={PenLine} {...card('writing')} className="md:col-span-2" delay={0.16}>
          <div className="flex flex-wrap gap-2">
            {(['expand', 'summarize', 'tone'] as const).map(action => (
              <span key={action} className="border-border rounded-md border px-3 py-1.5 text-xs font-medium">
                {t(`ai.cards.writing.${action}`)}
              </span>
            ))}
          </div>
        </Card>
        <Card icon={Cpu} {...card('models')} className="md:col-span-6" delay={0}>
          <div className="flex flex-wrap gap-2">
            {MODELS.map((model, index) => (
              <span
                key={model}
                className={cn(
                  'rounded-md px-4 py-2 text-sm font-medium',
                  index === 0 ? 'bg-primary text-primary-foreground' : 'border-border border'
                )}
              >
                {model}
              </span>
            ))}
            <span className="text-muted-foreground self-center px-2 text-sm">OpenRouter</span>
          </div>
        </Card>
      </div>
    </Section>
  )
}
