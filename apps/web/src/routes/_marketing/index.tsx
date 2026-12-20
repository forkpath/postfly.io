import { createFileRoute } from '@tanstack/react-router'

import { Hero } from '~/components/marketing/hero/hero'
import { AiBento } from '~/components/marketing/landing/ai-bento'
import { Audience } from '~/components/marketing/landing/audience'
import { Automation } from '~/components/marketing/landing/automation'
import { FinalCta } from '~/components/marketing/landing/final-cta'
import { Journey } from '~/components/marketing/landing/journey'
import { Pillars } from '~/components/marketing/landing/pillars'
import { Proof } from '~/components/marketing/landing/proof'
import { FaqTeaser, PricingTeaser } from '~/components/marketing/landing/teasers'
import { Testimonials } from '~/components/marketing/landing/testimonials'
import { marketingHead } from '~/utils/seo'

/* 营销首页 */
export const Route = createFileRoute('/_marketing/')({
  head: () => marketingHead('home'),
  component: HomePage
})

function HomePage() {
  return (
    <>
      <Hero />
      <Proof />
      <Audience />
      <Pillars />
      <Journey />
      <AiBento />
      <Automation />
      <Testimonials />
      <PricingTeaser />
      <FaqTeaser />
      <FinalCta />
    </>
  )
}
