import { Link } from '@tanstack/react-router'

import { AuthLink } from '~/components/marketing/ui/auth-link'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'
import { CONTACT_EMAIL, marketingPaths } from '~/constants/marketing/site'

import { LogoSVG, WordmarkSVG } from './logo'

const linkClass = 'text-muted-foreground hover:text-foreground text-sm transition-colors'

/* 营销站页脚 */
export function Footer() {
  const { t } = useSiteTranslation()
  return (
    <footer className="mx-auto w-full max-w-6xl px-5 pb-10 md:px-8">
      <div className="glass grid gap-10 rounded-xl p-8 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:p-10">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2.5">
            <LogoSVG />
            <WordmarkSVG className="h-5 w-auto" />
          </div>
          <p className="text-muted-foreground max-w-xs text-sm">{t('footer.tagline')}</p>
          <a href={`mailto:${CONTACT_EMAIL}`} className={linkClass}>
            {CONTACT_EMAIL}
          </a>
        </div>

        <nav aria-label={t('footer.product')} className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">{t('footer.product')}</h2>
          <Link to={marketingPaths.home} className={linkClass}>
            {t('footer.overview')}
          </Link>
          <Link to={marketingPaths.home} hash="how" className={linkClass}>
            {t('footer.howItWorks')}
          </Link>
          <Link to={marketingPaths.pricing} className={linkClass}>
            {t('nav.pricing')}
          </Link>
          <Link to={marketingPaths.download} className={linkClass}>
            {t('footer.apps')}
          </Link>
        </nav>

        <nav aria-label={t('footer.support')} className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">{t('footer.support')}</h2>
          <Link to={marketingPaths.faq} className={linkClass}>
            {t('nav.faq')}
          </Link>
          <Link to={marketingPaths.contact} className={linkClass}>
            {t('nav.contact')}
          </Link>
        </nav>

        <nav aria-label={t('footer.account')} className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">{t('footer.account')}</h2>
          <AuthLink to={marketingPaths.signIn} className={linkClass}>
            {t('footer.signIn')}
          </AuthLink>
          <AuthLink to={marketingPaths.register} className={linkClass}>
            {t('footer.createAccount')}
          </AuthLink>
        </nav>
      </div>
      <p className="text-muted-foreground mt-6 text-center text-xs">
        &copy; {new Date().getFullYear()} Postfly. {t('footer.copyright')}
      </p>
    </footer>
  )
}
