import type { BillingPeriod } from '~/constants/marketing/plans'

import { useState } from 'react'

import { Coins, Sparkles } from 'lucide-react'

import { FinalCta } from '~/components/marketing/landing/final-cta'
import { FaqList } from '~/components/marketing/ui/faq-list'
import { Reveal } from '~/components/marketing/ui/reveal'
import { Section, SectionHeading } from '~/components/marketing/ui/section'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'
import { PRICING_FAQ_IDS } from '~/constants/marketing/faq'

import { BillingToggle } from './billing-toggle'
import { CompareTable } from './compare-table'
import { PlanCards } from './plan-cards'

const EXAMPLES = ['a', 'b', 'c'] as const

/* 定价页：套餐卡片、逐项对比、积分说明与加购、付费问答 */
export function PricingPage() {
  const { t } = useSiteTranslation()
  const [period, setPeriod] = useState<BillingPeriod>('yearly')
  const faq = PRICING_FAQ_IDS.map(id => ({ id, question: t(`faq.items.${id}.q`), answer: t(`faq.items.${id}.a`) }))

  return (
    <>
      <Section className="pt-36 pb-12 md:pt-44 md:pb-16">
        <SectionHeading
          as="h1"
          eyebrow={t('pricing.eyebrow')}
          title={t('pricing.title')}
          subtitle={t('pricing.subtitle')}
        />
        <div className="mt-10 flex justify-center">
          <BillingToggle period={period} onChange={setPeriod} />
        </div>
        <div className="mt-12">
          <PlanCards period={period} />
        </div>
        <p className="text-muted-foreground mt-6 text-center text-xs">{t('pricing.currencyNote')}</p>
      </Section>

      <Section className="py-12 md:py-16">
        <SectionHeading title={t('pricing.compare.title')} />
        <Reveal className="mt-10">
          <CompareTable />
        </Reveal>
      </Section>

      <Section className="grid gap-4 py-12 md:grid-cols-2 md:py-16">
        <Reveal className="glass flex flex-col gap-4 rounded-xl p-8">
          <span className="bg-primary/12 text-primary flex size-11 items-center justify-center rounded-full">
            <Sparkles className="size-5" aria-hidden />
          </span>
          <h2 className="text-2xl font-bold tracking-tight">{t('pricing.credits.title')}</h2>
          <p className="text-muted-foreground text-[15px] leading-relaxed">{t('pricing.credits.body')}</p>
          <ul className="flex flex-col gap-2 text-sm">
            {EXAMPLES.map(example => (
              <li key={example} className="glass-thin rounded-md px-4 py-2.5">
                {t(`pricing.credits.examples.${example}`)}
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal
          delay={0.08}
          className="bg-primary text-primary-foreground shadow-primary-glow flex flex-col gap-4 rounded-xl p-8"
        >
          <span className="bg-primary-foreground/15 flex size-11 items-center justify-center rounded-full">
            <Coins className="size-5" aria-hidden />
          </span>
          <h2 className="text-2xl font-bold tracking-tight">{t('pricing.addon.title')}</h2>
          <p className="text-[15px] leading-relaxed opacity-85">{t('pricing.addon.body')}</p>
          <p className="mt-auto text-3xl font-bold tracking-tight">{t('pricing.addon.price')}</p>
        </Reveal>
      </Section>

      <Section className="max-w-3xl py-12 md:py-16">
        <SectionHeading title={t('pricing.faqTitle')} />
        <FaqList items={faq} className="mt-10" />
      </Section>

      <FinalCta />
    </>
  )
}
