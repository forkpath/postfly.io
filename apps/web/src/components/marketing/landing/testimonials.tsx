import { Quote } from 'lucide-react'

import { Reveal } from '~/components/marketing/ui/reveal'
import { Section, SectionHeading } from '~/components/marketing/ui/section'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'

const ITEMS = ['a', 'b', 'c'] as const

/* 用户评价。当前为示例内容，正式上线前替换成真实评价。 */
export function Testimonials() {
  const { t } = useSiteTranslation()
  return (
    <Section id="testimonials">
      <SectionHeading eyebrow={t('testimonials.eyebrow')} title={t('testimonials.title')} />
      <div className="mt-14 grid gap-4 md:grid-cols-3">
        {ITEMS.map((item, index) => (
          <Reveal key={item} delay={index * 0.1} className="glass flex flex-col gap-6 rounded-lg p-6 md:p-8">
            <Quote className="text-primary size-6" aria-hidden />
            <blockquote className="text-[15px] leading-relaxed">{t(`testimonials.items.${item}.quote`)}</blockquote>
            <div className="mt-auto flex items-center gap-3">
              <span className="from-primary/60 to-wall-3 size-10 rounded-full bg-gradient-to-br" aria-hidden />
              <div className="flex flex-col">
                <span className="text-sm font-semibold">{t(`testimonials.items.${item}.name`)}</span>
                <span className="text-muted-foreground text-xs">{t(`testimonials.items.${item}.role`)}</span>
              </div>
            </div>
          </Reveal>
        ))}
      </div>
      <p className="text-muted-foreground mt-6 text-center text-xs">{t('testimonials.note')}</p>
    </Section>
  )
}
