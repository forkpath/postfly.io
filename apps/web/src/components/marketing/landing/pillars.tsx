import { Check, Inbox, Send, Wand2 } from 'lucide-react'

import { Reveal } from '~/components/marketing/ui/reveal'
import { Section, SectionHeading } from '~/components/marketing/ui/section'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'

const PILLARS = [
  { id: 'collect', icon: Inbox },
  { id: 'create', icon: Wand2 },
  { id: 'publish', icon: Send }
] as const
const POINTS = ['a', 'b', 'c', 'd'] as const

/* 产品三条主线：收集、创作、发布 */
export function Pillars() {
  const { t } = useSiteTranslation()
  return (
    <Section id="how">
      <SectionHeading eyebrow={t('pillars.eyebrow')} title={t('pillars.title')} subtitle={t('pillars.subtitle')} />
      <div className="relative mt-14 grid gap-4 md:grid-cols-3">
        {PILLARS.map((pillar, index) => (
          <Reveal key={pillar.id} delay={index * 0.1} className="glass flex flex-col gap-5 rounded-lg p-6 md:p-8">
            <div className="flex items-center gap-3">
              <span className="bg-primary text-primary-foreground shadow-primary-glow flex size-11 items-center justify-center rounded-full">
                <pillar.icon className="size-5" aria-hidden />
              </span>
              <span className="text-muted-foreground font-mono text-sm">0{index + 1}</span>
            </div>
            <h3 className="text-2xl font-bold tracking-tight">{t(`pillars.${pillar.id}.title`)}</h3>
            <p className="text-muted-foreground text-[15px] leading-relaxed">{t(`pillars.${pillar.id}.body`)}</p>
            <ul className="border-foreground/10 mt-auto flex flex-col gap-2.5 border-t pt-5">
              {POINTS.map(point => (
                <li key={point} className="flex items-start gap-2.5 text-sm">
                  <Check className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />
                  {t(`pillars.${pillar.id}.points.${point}`)}
                </li>
              ))}
            </ul>
          </Reveal>
        ))}
      </div>
    </Section>
  )
}
