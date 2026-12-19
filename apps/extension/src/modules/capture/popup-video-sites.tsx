import type { VideoSite } from '@libs/asset-contract'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { browser } from 'wxt/browser'

import { contentRequests } from '@libs/api-client'
import { useTranslation } from '@libs/i18n'
import { Button } from '@libs/ui-web'

import { apiClient } from '~/lib/api'
import { siteOrigins } from '~/lib/capture/video-sites'

export interface PopupVideoSite {
  readonly site: VideoSite
  /** 浏览器是否已允许插件访问这个站点。 */
  readonly allowed: boolean
}

export interface PopupVideoSitesContentProps {
  /** 服务端已打开的站点；空列表时整块不显示。 */
  readonly sites: readonly PopupVideoSite[]
  /** 上一次申请被浏览器拒绝的站点。 */
  readonly refused?: VideoSite | null
  readonly asking?: boolean
  readonly onAllow?: (site: VideoSite) => void
}

/** 在各语言里写法相同的站点名，不走翻译。 */
const BRAND = { youtube: 'YouTube', x: 'X' } as const

/**
 * 弹窗里的「视频」：列出服务端已打开视频转储的站点。站点的访问权限安装时不申请，
 * 用户在这里逐站允许；允许后该站点的视频页上才会出现保存横幅。
 */
export const PopupVideoSitesContent = ({
  sites,
  refused = null,
  asking = false,
  onAllow
}: PopupVideoSitesContentProps) => {
  const { t } = useTranslation('product')
  if (sites.length === 0) return null

  return (
    <section className="flex w-full flex-col gap-2" aria-labelledby="popup-video-title" data-testid="popup-video-sites">
      <h2 id="popup-video-title" className="text-sm font-medium">
        {t('extension.video.sites.title')}
      </h2>
      <p className="text-muted-foreground text-xs text-pretty">{t('extension.video.sites.description')}</p>
      <ul className="flex flex-col gap-1">
        {sites.map(({ site, allowed }) => (
          <li
            key={site}
            className="flex items-center justify-between gap-2 text-sm"
            data-testid={`popup-video-site-${site}`}
          >
            <span>{site === 'youtube' || site === 'x' ? BRAND[site] : t(`extension.video.sites.name.${site}`)}</span>
            {allowed ? (
              <span className="text-muted-foreground text-xs" data-testid={`popup-video-allowed-${site}`}>
                {t('extension.video.sites.allowed')}
              </span>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={asking}
                onClick={() => onAllow?.(site)}
                data-testid={`popup-video-allow-${site}`}
              >
                {t('extension.video.sites.allow')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {refused && (
        <p role="alert" className="text-destructive text-xs" data-testid="popup-video-refused">
          {t('extension.video.sites.refused')}
        </p>
      )}
    </section>
  )
}

const KEY = ['extension', 'video-sites'] as const

export const PopupVideoSites = () => {
  const queryClient = useQueryClient()
  const [refused, setRefused] = useState<VideoSite | null>(null)

  const sites = useQuery({
    queryKey: KEY,
    queryFn: async () => {
      const rules = await contentRequests.listVideoSites(apiClient)
      return Promise.all(
        rules.map(async rule => ({
          site: rule.site,
          origins: siteOrigins(rule),
          allowed: await browser.permissions.contains({ origins: siteOrigins(rule) })
        }))
      )
    },
    retry: false
  })

  const allow = useMutation({
    mutationFn: async ({ site, asked }: { site: VideoSite; asked: Promise<boolean> }) => ({
      site,
      granted: await asked.catch(() => false)
    }),
    onSuccess: async ({ site, granted }) => {
      setRefused(granted ? null : site)
      await queryClient.invalidateQueries({ queryKey: KEY })
    }
  })

  // A browser only shows its permission prompt when asked straight from the click (Firefox is
  // strict about it), so the request starts here and the mutation only waits for the answer.
  const ask = (site: VideoSite) => {
    const origins = sites.data?.find(candidate => candidate.site === site)?.origins ?? []
    allow.mutate({ site, asked: Promise.resolve(browser.permissions.request({ origins })) })
  }

  return <PopupVideoSitesContent sites={sites.data ?? []} refused={refused} asking={allow.isPending} onAllow={ask} />
}
