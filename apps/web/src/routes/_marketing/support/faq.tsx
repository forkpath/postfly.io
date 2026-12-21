import { createFileRoute } from '@tanstack/react-router'

import { FaqPage } from '~/components/marketing/support/faq-page'
import { marketingHead } from '~/utils/seo'

/* Support › FAQ */
export const Route = createFileRoute('/_marketing/support/faq')({
  head: () => marketingHead('faq'),
  component: FaqPage
})
