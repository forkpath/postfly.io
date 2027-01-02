import type { ProductSection } from './nav'

import { useTranslation } from '@libs/i18n'
import { Badge } from '@libs/ui-web'

import { PRODUCT_NAV } from './nav'
import { ProductPage } from './product-shell'

type EmptySection = Exclude<ProductSection, 'library' | 'home' | 'studio'>

/** 还没实现的一级页面：先给出清楚的空状态，说明这里将来放什么。 */
export function ProductEmptyPage({ section }: { section: EmptySection }) {
  const { t } = useTranslation(['product'])
  const icon = PRODUCT_NAV.find(item => item.section === section)?.icon
  return (
    <ProductPage title={t(`product:nav.${section}`)}>
      <section className="border-border border flex h-full min-h-80 flex-col items-center justify-center gap-4 rounded-lg p-8 text-center">
        <span className="border-border border text-primary flex size-14 items-center justify-center rounded-lg [&>svg]:size-6">
          {icon}
        </span>
        <h2 className="text-foreground text-xl font-semibold text-balance">{t(`product:empty.${section}.title`)}</h2>
        <p className="text-muted-foreground max-w-md text-sm text-pretty">
          {t(`product:empty.${section}.description`)}
        </p>
        <Badge variant="secondary">{t('product:empty.comingSoon')}</Badge>
      </section>
    </ProductPage>
  )
}
