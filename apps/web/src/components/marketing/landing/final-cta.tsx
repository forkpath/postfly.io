import { Link } from '@tanstack/react-router'

import { ArrowRight, Download } from 'lucide-react'

import { Button } from '@libs/ui-web'

import { LogoSVG } from '~/components/marketing/layout/logo'
import { AuthLink } from '~/components/marketing/ui/auth-link'
import { Reveal } from '~/components/marketing/ui/reveal'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'
import { marketingPaths } from '~/constants/marketing/site'

/* 页面收尾的行动号召 */
export function FinalCta() {
  const { t } = useSiteTranslation()
  return (
    <section className="mx-auto w-full max-w-6xl px-5 py-20 md:px-8 md:py-28">
      <Reveal className="bg-primary text-primary-foreground shadow-primary-glow relative flex flex-col items-center gap-6 overflow-hidden rounded-xl px-6 py-16 text-center md:py-20">
        <LogoSVG className="absolute -right-10 -bottom-24 h-96 w-auto opacity-10" aria-hidden />
        <LogoSVG className="absolute -top-24 -left-6 h-72 w-auto rotate-12 opacity-10" aria-hidden />
        <h2 className="relative max-w-2xl text-3xl font-bold tracking-tight text-balance md:text-5xl">
          {t('cta.title')}
        </h2>
        <p className="relative max-w-xl text-base opacity-85 md:text-lg">{t('cta.subtitle')}</p>
        <div className="relative flex flex-wrap justify-center gap-3">
          <Button
            asChild
            size="lg"
            variant="secondary"
            className="bg-primary-foreground text-primary hover:bg-primary-foreground/90"
          >
            <AuthLink to={marketingPaths.register}>
              {t('cta.primary')}
              <ArrowRight aria-hidden />
            </AuthLink>
          </Button>
          <Button
            asChild
            size="lg"
            variant="ghost"
            className="border-primary-foreground/40 hover:bg-primary-foreground/10 hover:text-primary-foreground border"
          >
            <Link to={marketingPaths.download}>
              <Download aria-hidden />
              {t('cta.secondary')}
            </Link>
          </Button>
        </div>
      </Reveal>
    </section>
  )
}
