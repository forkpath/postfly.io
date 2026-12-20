import type { CompareCell, PlanId } from '~/constants/marketing/plans'

import { Fragment } from 'react'

import { Check, Minus } from 'lucide-react'

import { cn } from '@libs/ui-core'

import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'
import { COMPARE_GROUPS, PLAN_IDS } from '~/constants/marketing/plans'

/* 套餐逐项对比表：按权益分组，窄屏可横向滚动，首列固定 */
export function CompareTable() {
  const { t } = useSiteTranslation()

  const cell = (row: string, plan: PlanId, value: CompareCell) => {
    if (value === 'text') return t(`pricing.compare.values.${row}.${plan}`)
    return value ? (
      <>
        <Check className="text-primary mx-auto size-4" aria-hidden />
        <span className="sr-only">{t('pricing.compare.included')}</span>
      </>
    ) : (
      <>
        <Minus className="text-muted-foreground/60 mx-auto size-4" aria-hidden />
        <span className="sr-only">{t('pricing.compare.notIncluded')}</span>
      </>
    )
  }

  return (
    <div className="glass overflow-x-auto rounded-xl">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <caption className="sr-only">{t('pricing.compare.title')}</caption>
        <thead>
          <tr>
            <th scope="col" className="w-[40%] px-6 py-5 text-left font-semibold">
              {t('pricing.compare.feature')}
            </th>
            {PLAN_IDS.map(plan => (
              <th
                key={plan}
                scope="col"
                className={cn('px-4 py-5 text-center text-base font-bold', plan === 'plus' && 'text-primary')}
              >
                {t(`pricing.plans.${plan}.name`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {COMPARE_GROUPS.map(group => (
            <Fragment key={group.id}>
              <tr>
                <th
                  scope="colgroup"
                  colSpan={4}
                  className="bg-foreground/5 text-muted-foreground px-6 py-2.5 text-left text-xs font-semibold tracking-wide uppercase"
                >
                  {t(`pricing.compare.groups.${group.id}`)}
                </th>
              </tr>
              {group.rows.map(row => (
                <tr key={row.id} className="border-foreground/8 border-t">
                  <th scope="row" className="px-6 py-3.5 text-left font-medium">
                    {t(`pricing.compare.rows.${row.id}`)}
                  </th>
                  {PLAN_IDS.map(plan => (
                    <td
                      key={plan}
                      className={cn('px-4 py-3.5 text-center', plan === 'plus' && 'bg-primary/5 font-medium')}
                    >
                      {cell(row.id, plan, row.cells[plan])}
                    </td>
                  ))}
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}
