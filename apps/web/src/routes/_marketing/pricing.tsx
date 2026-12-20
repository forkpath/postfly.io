import { createFileRoute } from '@tanstack/react-router'

import { PricingPage } from '~/components/marketing/pricing/pricing-page'
import { marketingHead } from '~/utils/seo'

/* 定价页 */
export const Route = createFileRoute('/_marketing/pricing')({
  head: () => marketingHead('pricing'),
  component: PricingPage
})
