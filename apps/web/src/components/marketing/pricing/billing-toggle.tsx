import type { BillingPeriod } from '~/constants/marketing/plans'

import { motion } from 'motion/react'

import { cn } from '@libs/ui-core'

import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'

const PERIODS: readonly BillingPeriod[] = ['monthly', 'yearly']

/* 月付 / 年付切换 */
export function BillingToggle({
  period,
  onChange
}: {
  period: BillingPeriod
  onChange: (period: BillingPeriod) => void
}) {
  const { t } = useSiteTranslation()
  return (
    <div role="radiogroup" aria-label={t('pricing.billing')} className="glass-thin flex w-fit gap-1 rounded-full p-1">
      {PERIODS.map(item => {
        const selected = item === period
        return (
          <button
            key={item}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(item)}
            className={cn(
              'relative flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors',
              selected ? 'text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {selected && (
              <motion.span
                layoutId="billing-pill"
                className="bg-primary shadow-primary-glow absolute inset-0 rounded-full"
              />
            )}
            <span className="relative">{t(`pricing.${item}`)}</span>
            {item === 'yearly' && (
              <span
                className={cn(
                  'relative rounded-full px-2 py-0.5 text-[11px]',
                  selected ? 'bg-primary-foreground/20' : 'bg-primary/12 text-primary'
                )}
              >
                {t('pricing.yearlySave')}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
