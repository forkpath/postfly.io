import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'

import { ChevronDown, CircleHelp, Mail, Menu, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'

import { Button, cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@libs/ui-web'

import { AuthLink } from '~/components/marketing/ui/auth-link'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'
import { marketingPaths } from '~/constants/marketing/site'

import { LanguageToggle } from './language-toggle'
import { Logo } from './logo'
import { ModeToggle } from './mode-toggle'

const linkClass =
  'text-muted-foreground hover:text-foreground data-[status=active]:text-foreground rounded-full px-3.5 py-2 text-sm font-medium transition-colors'

/* 营销站导航：悬浮玻璃胶囊，Support 下拉含 FAQ 与 Contact us 两个子菜单 */
export function Navbar() {
  const { t } = useSiteTranslation()
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const supportLinks = [
    { to: marketingPaths.faq, label: t('nav.faq'), hint: t('nav.faqHint'), icon: CircleHelp },
    { to: marketingPaths.contact, label: t('nav.contact'), hint: t('nav.contactHint'), icon: Mail }
  ] as const

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-3 pt-3 md:px-6 md:pt-4">
      <nav
        aria-label={t('nav.main')}
        className={cn(
          'mx-auto flex max-w-6xl items-center justify-between gap-4 rounded-full px-4 py-2 transition-[background-color,box-shadow,border-color] duration-300 md:px-5',
          scrolled || open ? 'glass-strong' : 'border border-transparent'
        )}
      >
        <Logo />

        <div className="hidden items-center gap-1 lg:flex">
          <Link
            to={marketingPaths.home}
            hash="how"
            className={linkClass}
            activeOptions={{ exact: true, includeHash: true }}
          >
            {t('nav.product')}
          </Link>
          <Link to={marketingPaths.pricing} className={linkClass}>
            {t('nav.pricing')}
          </Link>
          <Link to={marketingPaths.download} className={linkClass}>
            {t('nav.download')}
          </Link>
          <DropdownMenu>
            <DropdownMenuTrigger className={cn(linkClass, 'group flex cursor-pointer items-center gap-1 outline-none')}>
              {t('nav.support')}
              <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" sideOffset={12} className="w-72 rounded-lg p-2">
              {supportLinks.map(link => (
                <DropdownMenuItem key={link.to} asChild className="cursor-pointer rounded-md p-3">
                  <Link to={link.to} className="flex items-start gap-3">
                    <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-full">
                      <link.icon className="size-4" aria-hidden />
                    </span>
                    <span className="flex flex-col">
                      <span className="text-sm font-semibold">{link.label}</span>
                      <span className="text-muted-foreground text-xs">{link.hint}</span>
                    </span>
                  </Link>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="flex items-center gap-1">
          <LanguageToggle />
          <ModeToggle />
          <Button asChild variant="ghost" size="sm" className="hidden lg:inline-flex">
            <AuthLink to={marketingPaths.signIn}>{t('nav.signIn')}</AuthLink>
          </Button>
          <Button asChild size="sm" className="hidden sm:inline-flex">
            <AuthLink to={marketingPaths.register}>{t('nav.startFree')}</AuthLink>
          </Button>
          <button
            type="button"
            onClick={() => setOpen(value => !value)}
            aria-expanded={open}
            aria-controls="marketing-mobile-menu"
            aria-label={open ? t('nav.closeMenu') : t('nav.openMenu')}
            className="hover:bg-foreground/5 flex size-9 cursor-pointer items-center justify-center rounded-full lg:hidden"
          >
            {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {open && (
          <motion.div
            id="marketing-mobile-menu"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="glass-strong mx-auto mt-2 flex max-w-6xl flex-col gap-1 rounded-xl p-3 lg:hidden"
          >
            {[
              { to: marketingPaths.home, label: t('nav.product') },
              { to: marketingPaths.pricing, label: t('nav.pricing') },
              { to: marketingPaths.download, label: t('nav.download') }
            ].map(link => (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => setOpen(false)}
                className="hover:bg-foreground/5 rounded-md px-4 py-3 text-sm font-medium"
              >
                {link.label}
              </Link>
            ))}
            <p className="text-muted-foreground px-4 pt-3 pb-1 text-xs font-semibold tracking-wide uppercase">
              {t('nav.support')}
            </p>
            {supportLinks.map(link => (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => setOpen(false)}
                className="hover:bg-foreground/5 flex items-center gap-3 rounded-md px-4 py-3 text-sm font-medium"
              >
                <link.icon className="text-primary size-4" aria-hidden />
                {link.label}
              </Link>
            ))}
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button asChild variant="outline">
                <AuthLink to={marketingPaths.signIn}>{t('nav.signIn')}</AuthLink>
              </Button>
              <Button asChild>
                <AuthLink to={marketingPaths.register}>{t('nav.startFree')}</AuthLink>
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  )
}
