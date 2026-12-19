import type { Job } from '@libs/asset-contract'

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { contentKeys, contentMutations, contentQueries, useApiClient } from '@libs/api-client'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Button, Icons, Popover, PopoverContent, PopoverTrigger, Progress } from '@libs/ui-web'

import { useWorkspaceId } from './product-shell'
import { useUploads } from './uploads'

/** 有任务在跑或面板开着时，每隔这么久取一次任务列表。 */
export const ACTIVITY_POLL_MS = 3000
/** 没有任务在跑时的取数间隔：只为了发现别的端或别的成员新发起的任务。 */
export const ACTIVITY_IDLE_POLL_MS = 30_000
/** 面板里列出的最近任务个数。 */
export const ACTIVITY_LIMIT = 20

const IN_PROGRESS: ReadonlyArray<Job['status']> = ['queued', 'running']

/** 有专门文案的失败原因；其余的一律显示「处理失败」，不把内部报错直接给用户看。 */
const REASONS: ReadonlyMap<string, string> = new Map([
  ['unreadable_media', 'unreadableMedia'],
  ['ffprobe_failed', 'unreadableMedia'],
  ['ffprobe_output_invalid', 'unreadableMedia'],
  ['ffmpeg_failed', 'conversionFailed'],
  ['asset_missing', 'assetMissing'],
  ['fetch_blocked', 'fetchBlocked'],
  ['fetch_not_image', 'fetchNotImage'],
  ['fetch_too_large', 'fetchTooLarge'],
  ['fetch_refused', 'fetchFailed'],
  ['fetch_redirects', 'fetchFailed'],
  ['fetch_unreachable', 'fetchFailed'],
  ['clip_too_large', 'clipTooLarge'],
  ['clip_unreadable', 'clipUnreadable'],
  ['site_not_enabled', 'videoSiteOff'],
  ['video_unavailable', 'videoUnavailable'],
  ['no_video', 'videoTooLarge'],
  ['too_large', 'videoTooLarge'],
  ['download_failed', 'videoFailed'],
  ['timeout', 'videoFailed'],
  ['yt_dlp_unavailable', 'videoFailed'],
  ['url_unsupported', 'linkUnsupported'],
  ['url_too_large', 'linkTooLarge'],
  ['url_failed', 'linkFailed']
])

const TYPES: Readonly<Record<Job['type'], string>> = {
  'media.extract-metadata': 'extractMetadata',
  'media.make-preview': 'makePreview',
  'ingest.image': 'ingestImage',
  'ingest.web': 'ingestWeb',
  'ingest.video': 'ingestVideo',
  'ingest.url': 'ingestUrl'
}

/** What a job is called before it has made its asset. */
const PENDING_TITLES: Readonly<Partial<Record<Job['type'], string>>> = {
  'ingest.image': 'product:activity.webImage',
  'ingest.video': 'product:activity.webVideo',
  'ingest.url': 'product:activity.sharedLink'
}

export function jobReasonKey(job: Pick<Job, 'error'>): string {
  return `product:activity.reason.${REASONS.get(job.error?.code ?? '') ?? 'unknown'}`
}

/** 顶栏的 Activity：正在进行的个数，点开是最近的处理任务，失败的可以看到原因并重试。 */
export function ActivityButton() {
  const { t, i18n } = useTranslation(['product'])
  const api = useApiClient()
  const client = useQueryClient()
  const organizationId = useWorkspaceId()
  const uploads = useUploads()
  const [open, setOpen] = useState(false)
  const [retryError, setRetryError] = useState<string | null>(null)

  const jobs = useQuery({
    ...contentQueries.jobs(api, { organizationId, limit: ACTIVITY_LIMIT }),
    refetchInterval: query => {
      const busy = query.state.data?.items.some(job => IN_PROGRESS.includes(job.status)) ?? false
      return open || busy || uploads.active > 0 ? ACTIVITY_POLL_MS : ACTIVITY_IDLE_POLL_MS
    }
  })
  const { refetch } = jobs
  // 一个文件传完，它的处理任务才出现；不等下一次定时取数，马上取一次。
  const uploading = useRef(uploads.active)
  useEffect(() => {
    if (uploads.active < uploading.current) void refetch()
    uploading.current = uploads.active
  }, [uploads.active, refetch])
  const change = (next: boolean) => {
    setOpen(next)
    // 打开面板时看到的应该是此刻的状态。
    if (next) void refetch()
  }
  const refresh = () => {
    void client.invalidateQueries({ queryKey: contentKeys.jobs(organizationId) })
    void client.invalidateQueries({ queryKey: contentKeys.assets(organizationId) })
  }
  const retry = useMutation(
    contentMutations.retryJob.options(
      api,
      { organizationId },
      {
        onMutate: () => setRetryError(null),
        onSuccess: refresh,
        // 多半是别人已经重试过了：重新取一次，让列表显示真实状态。
        onError: (_error, { id }) => {
          setRetryError(id)
          refresh()
        }
      }
    )
  )

  const items = jobs.data?.items ?? []
  const running = uploads.active + items.filter(job => IN_PROGRESS.includes(job.status)).length
  const time = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'short', timeStyle: 'short' })

  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size={running > 0 ? 'sm' : 'icon-sm'}
          className={cn('rounded-full', running > 0 && 'glass-thin gap-2 px-3')}
          aria-label={t('product:topbar.activity')}
          data-testid="activity-button"
        >
          {running > 0 ? (
            <>
              <Icons.Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
              <span role="status">{t('product:topbar.activityRunning', { count: running })}</span>
            </>
          ) : (
            <Icons.Activity className="size-4.5" />
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex max-h-[70dvh] w-96 max-w-[calc(100vw-1.5rem)] flex-col gap-3">
        <h2 className="text-sm font-semibold">{t('product:activity.title')}</h2>
        {jobs.isError ? (
          <p className="text-destructive text-sm" role="alert">
            {t('product:activity.loadFailed')}
          </p>
        ) : items.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {t(jobs.isPending ? 'product:activity.loading' : 'product:activity.empty')}
          </p>
        ) : (
          <ul className="flex min-h-0 flex-col gap-3 overflow-y-auto" aria-label={t('product:activity.title')}>
            {items.map(job => (
              <li key={job.id} className="flex flex-col gap-1.5 text-sm" data-status={job.status} data-job={job.id}>
                <div className="flex items-center gap-2">
                  <StatusIcon status={job.status} />
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {job.assetTitle ??
                      // A download has no asset until it succeeds; without this it would read "Deleted asset".
                      t(PENDING_TITLES[job.type] ?? 'product:activity.deletedAsset')}
                  </span>
                  {job.status === 'running' && (
                    <span className="text-muted-foreground tabular-nums">
                      {t('product:library.uploadProgress', { percent: job.progress })}
                    </span>
                  )}
                  {job.status === 'failed' && (
                    <Button
                      variant="outline"
                      size="xs"
                      disabled={retry.isPending}
                      onClick={() => retry.mutate({ id: job.id })}
                    >
                      <Icons.RefreshCw />
                      {t('product:activity.retry')}
                    </Button>
                  )}
                </div>
                <p className="text-muted-foreground truncate pl-6 text-xs">
                  {t(`product:activity.type.${TYPES[job.type]}`)}
                  {' · '}
                  {t(`product:activity.status.${job.status}`)}
                  {job.finishedAt ? ` · ${time.format(new Date(job.finishedAt))}` : ''}
                </p>
                {job.status === 'running' && <Progress value={job.progress} className="ml-6 h-1 w-auto" />}
                {job.status === 'failed' && (
                  <p className="text-destructive pl-6 text-xs" role="alert">
                    {t(retryError === job.id ? 'product:activity.retryFailed' : jobReasonKey(job))}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}

function StatusIcon({ status }: { status: Job['status'] }) {
  if (status === 'running') return <Icons.Loader2 className="size-4 shrink-0 animate-spin motion-reduce:animate-none" />
  if (status === 'queued') return <Icons.ClockFading className="text-muted-foreground size-4 shrink-0" />
  if (status === 'failed') return <Icons.AlertTriangle className="text-destructive size-4 shrink-0" />
  if (status === 'canceled') return <Icons.X className="text-muted-foreground size-4 shrink-0" />
  return <Icons.CheckCircle2 className="text-muted-foreground size-4 shrink-0" />
}
