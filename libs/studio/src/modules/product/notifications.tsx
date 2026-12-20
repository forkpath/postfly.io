import type { Notification } from '@libs/asset-contract'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { contentKeys, contentMutations, contentQueries, useApiClient } from '@libs/api-client'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Button, Icons, Popover, PopoverContent, PopoverTrigger } from '@libs/ui-web'

import { pathsConfig } from '../../config/paths'
import { jobReasonKey } from './activity'
import { useLibraryIntent } from './library/library-intent'
import { useWorkspaceId } from './product-shell'

/** 多久取一次通知：任务在别的端（手机、插件）发起，这里只能定时去问。 */
export const NOTIFICATIONS_POLL_MS = 30_000
/** 面板里列出的最近通知条数。 */
export const NOTIFICATIONS_LIMIT = 20
/** 铃铛上的数字封顶，超过显示「9+」。 */
const BADGE_MAX = 9

/** 通知说的是哪一类内容：视频转储是「视频」，其余（分享的链接及其后续处理）都是「链接」。 */
function subject(notification: Pick<Notification, 'jobType'>): 'video' | 'link' {
  return notification.jobType === 'ingest.video' ? 'video' : 'link'
}

/** 一条通知的正文：成功说存好了；失败给出人能看懂的原因，没有专门文案的原因只说没能保存。 */
export function notificationTextKey(notification: Pick<Notification, 'kind' | 'jobType' | 'errorCode'>): string {
  if (notification.kind === 'job.succeeded') return `product:notifications.succeeded.${subject(notification)}`
  const reason = jobReasonKey({ error: { code: notification.errorCode ?? '', message: '' } })
  return reason.endsWith('.unknown') ? `product:notifications.failed.${subject(notification)}` : reason
}

/**
 * 顶栏的铃铛：未读条数，点开是最近的通知。打开面板就把未读的标为已读（这一次仍然带着「新」的标记显示）；
 * 成功的通知可以点开对应的资产。
 */
export function NotificationsButton() {
  const { t, i18n } = useTranslation(['product'])
  const api = useApiClient()
  const client = useQueryClient()
  const navigate = useNavigate()
  const organizationId = useWorkspaceId()
  const { send } = useLibraryIntent()
  const [open, setOpen] = useState(false)
  // 打开面板那一刻未读的通知：标为已读之后，这次打开期间仍然标「新」。
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set())

  const notifications = useQuery({
    ...contentQueries.notifications(api, { organizationId, limit: NOTIFICATIONS_LIMIT }),
    refetchInterval: NOTIFICATIONS_POLL_MS
  })
  const markRead = useMutation(
    contentMutations.markNotificationsRead.options(
      api,
      { organizationId },
      { onSettled: () => void client.invalidateQueries({ queryKey: contentKeys.notifications(organizationId) }) }
    )
  )

  const items = notifications.data?.items ?? []
  const unread = notifications.data?.unread ?? 0

  const change = (next: boolean) => {
    setOpen(next)
    if (!next) return
    setFresh(new Set(items.filter(item => !item.readAt).map(item => item.id)))
    // 未读数可能包含面板里没列出的更早的通知：一并标为已读。
    if (unread > 0) markRead.mutate({})
  }
  const openAsset = (assetId: string) => {
    setOpen(false)
    send({ kind: 'asset', assetId })
    void navigate({ to: pathsConfig.app.library as never })
  }
  const time = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'short', timeStyle: 'short' })

  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="relative rounded-full"
          aria-label={
            unread > 0 ? t('product:notifications.unread', { count: unread }) : t('product:topbar.notifications')
          }
          data-testid="notifications-button"
        >
          <Icons.Bell className="size-4.5" />
          {unread > 0 && (
            <span
              aria-hidden
              data-testid="notifications-badge"
              className="bg-primary text-primary-foreground absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold tabular-nums"
            >
              {unread > BADGE_MAX ? `${BADGE_MAX}+` : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex max-h-[70dvh] w-96 max-w-[calc(100vw-1.5rem)] flex-col gap-3">
        <h2 className="text-sm font-semibold">{t('product:notifications.title')}</h2>
        {notifications.isError ? (
          <p className="text-destructive text-sm" role="alert">
            {t('product:notifications.loadFailed')}
          </p>
        ) : items.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {t(notifications.isPending ? 'product:notifications.loading' : 'product:notifications.empty')}
          </p>
        ) : (
          <ul className="flex min-h-0 flex-col gap-3 overflow-y-auto" aria-label={t('product:notifications.title')}>
            {items.map(item => {
              const failed = item.kind === 'job.failed'
              const isNew = fresh.has(item.id) || !item.readAt
              const assetId = failed ? null : item.assetId
              return (
                <li
                  key={item.id}
                  className="flex flex-col gap-1 text-sm"
                  data-notification={item.id}
                  data-kind={item.kind}
                  data-new={isNew}
                >
                  <div className="flex items-center gap-2">
                    {failed ? (
                      <Icons.AlertTriangle className="text-destructive size-4 shrink-0" />
                    ) : (
                      <Icons.CheckCircle2 className="text-muted-foreground size-4 shrink-0" />
                    )}
                    <span className={cn('min-w-0 flex-1 truncate', isNew ? 'font-semibold' : 'font-medium')}>
                      {item.title ?? t('product:notifications.untitled')}
                    </span>
                    {isNew && (
                      <span className="bg-primary/10 text-primary rounded-full px-1.5 py-0.5 text-[10px] font-semibold">
                        {t('product:notifications.new')}
                      </span>
                    )}
                    {assetId && (
                      <Button variant="outline" size="xs" onClick={() => openAsset(assetId)}>
                        {t('product:notifications.open')}
                      </Button>
                    )}
                  </div>
                  <p className={cn('pl-6 text-xs', failed ? 'text-destructive' : 'text-muted-foreground')}>
                    {t(notificationTextKey(item))}
                    {' · '}
                    {time.format(new Date(item.createdAt))}
                  </p>
                </li>
              )
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}
