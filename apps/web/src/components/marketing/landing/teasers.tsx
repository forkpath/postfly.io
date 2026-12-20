import { Link } from '@tanstack/react-router'

import { ArrowRight } from 'lucide-react'

import { Button } from '@libs/ui-web'

import { PlanCards } from '~/components/marketing/pricing/plan-cards'
import { FaqList } from '~/components/marketing/ui/faq-list'
import { Section, SectionHeading } from '~/components/marketing/ui/section'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'
import { HOME_FAQ_IDS } from '~/constants/marketing/faq'
import { marketingPaths } from '~/constants/marketing/site'

/* 首页的定价预览 */
export function PricingTeaser() {
  const { t } = useSiteTranslation()
  return (
    <Section id="pricing">
      <SectionHeading
        eyebrow={t('pricingTeaser.eyebrow')}
        title={t('pricingTeaser.title')}
        subtitle={t('pricingTeaser.subtitle')}
      />
      <div className="mt-14">
        <PlanCards period="monthly" />
      </div>
      <div className="mt-8 flex justify-center">
        <Button asChild variant="outline" size="lg">
          <Link to={marketingPaths.pricing}>
            {t('pricingTeaser.cta')}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </div>
    </Section>
  )
}

/* 首页的常见问题预览 */
export function FaqTeaser() {
  const { t } = useSiteTranslation()
  const items = HOME_FAQ_IDS.map(id => ({ id, question: t(`faq.items.${id}.q`), answer: t(`faq.items.${id}.a`) }))
  return (
    <Section id="faq" className="max-w-3xl">
      <SectionHeading eyebrow={t('faqTeaser.eyebrow')} title={t('faqTeaser.title')} />
      <FaqList items={items} className="mt-12" />
      <div className="mt-8 flex justify-center">
        <Button asChild variant="outline" size="lg">
          <Link to={marketingPaths.faq}>
            {t('faqTeaser.cta')}
            <ArrowRight aria-hidden />
          </Link>
        </Button>
      </div>
    </Section>
  )
}
