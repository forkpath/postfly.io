import type { ClientId, PlatformId } from '~/constants/marketing/clients'
import type { LucideIcon } from 'lucide-react'

import { useEffect, useState } from 'react'

import { ArrowRight, Check, Globe, Monitor, Puzzle, RefreshCw, Smartphone } from 'lucide-react'

import { Badge, Button, cn } from '@libs/ui-web'

import { AuthLink } from '~/components/marketing/ui/auth-link'
import { Reveal } from '~/components/marketing/ui/reveal'
import { Section, SectionHeading } from '~/components/marketing/ui/section'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'
import { clientForPlatform, CLIENTS, detectPlatform, FEATURE_IDS } from '~/constants/marketing/clients'
import { marketingPaths } from '~/constants/marketing/site'

const ICONS: Record<ClientId, LucideIcon> = { web: Globe, desktop: Monitor, mobile: Smartphone, extension: Puzzle }

/* 下载页：每个客户端一张卡片，列出下载入口与核心功能；按访客设备置顶推荐 */
export function DownloadPage() {
  const { t } = useSiteTranslation()
  const [platform, setPlatform] = useState<PlatformId | null>(null)
  useEffect(() => setPlatform(detectPlatform(navigator.userAgent)), [])
  const recommended = platform ? clientForPlatform(platform) : null

  return (
    <>
      <Section className="pt-36 pb-10 md:pt-44 md:pb-12">
        <SectionHeading
          as="h1"
          eyebrow={t('download.eyebrow')}
          title={t('download.title')}
          subtitle={t('download.subtitle')}
        />
      </Section>

      <section className="mx-auto grid w-full max-w-6xl gap-4 px-5 md:grid-cols-2 md:px-8">
        {CLIENTS.map((client, index) => {
          const Icon = ICONS[client.id]
          const base = `download.clients.${client.id}`
          return (
            <Reveal key={client.id} delay={(index % 2) * 0.08} className="flex">
              <article
                data-testid={`client-${client.id}`}
                className={cn(
                  'relative flex w-full flex-col gap-6 rounded-xl p-7 md:p-8',
                  recommended === client.id ? 'glass-strong ring-primary ring-2' : 'glass'
                )}
              >
                {recommended === client.id && (
                  <span className="bg-primary text-primary-foreground shadow-primary-glow absolute -top-3 left-7 rounded-full px-3 py-1 text-xs font-semibold">
                    {t('download.recommended')}
                  </span>
                )}
                <header className="flex items-start gap-4">
                  <span className="bg-primary text-primary-foreground shadow-primary-glow flex size-12 shrink-0 items-center justify-center rounded-[14px]">
                    <Icon className="size-6" aria-hidden />
                  </span>
                  <div className="flex flex-col gap-1">
                    <h2 className="text-2xl font-bold tracking-tight">{t(`${base}.name`)}</h2>
                    <p className="text-primary text-sm font-semibold">{t(`${base}.tagline`)}</p>
                  </div>
                </header>
                <p className="text-muted-foreground text-[15px] leading-relaxed">{t(`${base}.body`)}</p>

                <div className="flex flex-col gap-3">
                  <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
                    {t('download.coreFeatures')}
                  </h3>
                  <ul className="flex flex-col gap-2.5">
                    {FEATURE_IDS.map(id => (
                      <li key={id} className="flex items-start gap-2.5 text-sm">
                        <Check className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />
                        {t(`${base}.features.${id}`)}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="border-foreground/10 mt-auto flex flex-col gap-4 border-t pt-6">
                  <div className="flex flex-wrap gap-2">
                    {client.downloads.map(download =>
                      download.href ? (
                        <Button key={download.platform} asChild>
                          {client.id === 'web' ? (
                            <AuthLink to={marketingPaths.register}>
                              {t('download.openWeb')}
                              <ArrowRight aria-hidden />
                            </AuthLink>
                          ) : (
                            <a href={download.href} rel="noreferrer">
                              {t(`download.platforms.${download.platform}`)}
                              <ArrowRight aria-hidden />
                            </a>
                          )}
                        </Button>
                      ) : (
                        <span
                          key={download.platform}
                          className="glass-thin flex h-10 items-center gap-2 rounded-full pr-2 pl-4 text-sm font-semibold"
                          data-testid={`download-${download.platform}`}
                        >
                          {t(`download.platforms.${download.platform}`)}
                          <Badge variant="secondary">{t('download.comingSoon')}</Badge>
                        </span>
                      )
                    )}
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {t('download.requirements')}: {t(`${base}.requirement`)}
                  </p>
                </div>
              </article>
            </Reveal>
          )
        })}
      </section>

      <Section className="py-16 md:py-20">
        <Reveal className="glass flex flex-col items-start gap-5 rounded-xl p-8 md:flex-row md:items-center md:p-10">
          <span className="bg-primary/12 text-primary flex size-14 shrink-0 items-center justify-center rounded-full">
            <RefreshCw className="size-6" aria-hidden />
          </span>
          <div className="flex flex-1 flex-col gap-2">
            <h2 className="text-2xl font-bold tracking-tight">{t('download.syncTitle')}</h2>
            <p className="text-muted-foreground max-w-2xl text-[15px] leading-relaxed">{t('download.syncBody')}</p>
          </div>
          <Button asChild size="lg">
            <AuthLink to={marketingPaths.register}>
              {t('nav.startFree')}
              <ArrowRight aria-hidden />
            </AuthLink>
          </Button>
        </Reveal>
      </Section>
    </>
  )
}
