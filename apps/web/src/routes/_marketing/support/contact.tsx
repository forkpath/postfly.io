import { createFileRoute } from '@tanstack/react-router'

import { ContactPage } from '~/components/marketing/support/contact-page'
import { marketingHead } from '~/utils/seo'

/* Support › Contact us */
export const Route = createFileRoute('/_marketing/support/contact')({
  head: () => marketingHead('contact'),
  component: () => <ContactPage />
})
