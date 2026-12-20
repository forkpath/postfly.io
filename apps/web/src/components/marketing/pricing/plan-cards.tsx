import type { BillingPeriod } from '~/constants/marketing/plans'

import { Check } from 'lucide-react'

import { Button, cn } from '@libs/ui-web'

import { AuthLink } from '~/components/marketing/ui/auth-link'
import { Reveal } from '~/components/marketing/ui/reveal'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'
import { formatPrice, HIGHLIGHT_IDS, monthlyPrice, PLANS } from '~/constants/marketing/plans'
import { marketingPaths } from '~/constants/marketing/site'

/* 三档套餐卡片：价格随付费周期变化，中间一档突出显示 */
export function PlanCards({ period }: { period: BillingPeriod }) {
  const { t } = useSiteTranslation()
  return (
    <div className="grid items-stretch gap-4 lg:grid-cols-3">
      {PLANS.map((plan, index) => {
        const name = t(`pricing.plans.${plan.id}.name`)
        return (
          <Reveal key={plan.id} delay={index * 0.08} className="flex">
            <article
              data-testid={`plan-${plan.id}`}
              className={cn(
                'relative flex w-full flex-col gap-6 rounded-xl p-7 md:p-8',
                plan.featured ? 'glass-strong ring-primary ring-2' : 'glass'
              )}
            >
              {plan.featured && (
                <span className="bg-primary text-primary-foreground shadow-primary-glow absolute -top-3 left-7 rounded-full px-3 py-1 text-xs font-semibold">
                  {t('pricing.popular')}
                </span>
              )}
              <header className="flex flex-col gap-2">
                <h3 className="text-xl font-bold tracking-tight">{name}</h3>
                <p className="text-muted-foreground text-sm">{t(`pricing.plans.${plan.id}.tagline`)}</p>
              </header>
              <div className="flex flex-col gap-1">
                <p className="flex items-baseline gap-1.5">
                  <span className="text-5xl font-bold tracking-tight" data-testid={`price-${plan.id}`}>
                    {formatPrice(monthlyPrice(plan, period))}
                  </span>
                  <span className="text-muted-foreground text-sm">{t('pricing.perMonth')}</span>
                </p>
                <p className="text-muted-foreground text-sm">
                  {plan.monthly === 0
                    ? t('pricing.freeForever')
                    : period === 'yearly'
                      ? t('pricing.billedYearly', { amount: plan.yearly })
                      : t('pricing.billedMonthly')}
                </p>
              </div>
              <Button asChild size="lg" variant={plan.featured ? 'default' : 'outline'} className="w-full">
                <AuthLink to={marketingPaths.register}>{t(`pricing.plans.${plan.id}.cta`)}</AuthLink>
              </Button>
              <ul className="border-foreground/10 flex flex-col gap-3 border-t pt-6">
                {HIGHLIGHT_IDS.map(id => (
                  <li key={id} className="flex items-start gap-2.5 text-sm">
                    <Check className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />
                    {t(`pricing.plans.${plan.id}.highlights.${id}`)}
                  </li>
                ))}
              </ul>
            </article>
          </Reveal>
        )
      })}
    </div>
  )
}
