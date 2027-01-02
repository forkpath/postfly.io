import type { UploadItem } from '../uploads'
import type { Asset, AssetType, Job, Usage } from '@libs/asset-contract'

import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { contentQueries, useApiClient } from '@libs/api-client'
import { assetMeta, formatBytes } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Button, Icons, Progress } from '@libs/ui-web'

import { pathsConfig } from '../../../config/paths'
import { ACTIVITY_LIMIT, ACTIVITY_POLL_MS } from '../activity'
import { AssetThumbnail } from '../library/asset-card'
import { useLibraryIntent } from '../library/library-intent'
import { ProductPage, useWorkspaceId } from '../product-shell'
import { useUploads } from '../uploads'

/** Home 上「最近收集」显示的个数。 */
export const HOME_RECENT_LIMIT = 8
/** 有资产还在处理时，每隔这么久刷新一次最近收集。 */
export const HOME_POLL_MS = 4000

const TYPE_COLOR: Record<AssetType, string> = {
  image: 'bg-chart-1',
  video: 'bg-chart-2',
  audio: 'bg-chart-3',
  doc: 'bg-chart-4'
}
const UPLOADING: ReadonlyArray<UploadItem['state']> = ['queued', 'uploading', 'waiting']
const IN_PROGRESS: ReadonlyArray<Job['status']> = ['queued', 'running']

/** 产品首页：最近收集的内容、正在进行的上传和处理、占用的存储空间。 */
export function HomePage() {
  const { t } = useTranslation(['product'])
  const api = useApiClient()
  const organizationId = useWorkspaceId()
  const navigate = useNavigate()
  const { send } = useLibraryIntent()
  const uploads = useUploads()

  const recent = useQuery({
    ...contentQueries.assets(api, { organizationId, limit: HOME_RECENT_LIMIT }),
    refetchInterval: query =>
      query.state.data?.items.some(asset => asset.status === 'processing') ? HOME_POLL_MS : false
  })
  // 和顶栏 Activity 用同一份数据，不多发请求。
  const jobs = useQuery({
    ...contentQueries.jobs(api, { organizationId, limit: ACTIVITY_LIMIT }),
    refetchInterval: query =>
      query.state.data?.items.some(job => IN_PROGRESS.includes(job.status)) ? ACTIVITY_POLL_MS : false
  })
  const usage = useQuery(contentQueries.usage(api, { organizationId }))

  const open = (assetId?: string) => {
    if (assetId) send({ kind: 'asset', assetId })
    void navigate({ to: pathsConfig.app.library as never })
  }
  const uploading = uploads.items.filter(item => UPLOADING.includes(item.state))
  const running = (jobs.data?.items ?? []).filter(job => IN_PROGRESS.includes(job.status))
  const assets = recent.data?.items ?? []
  const empty = recent.isSuccess && assets.length === 0 && uploading.length === 0

  return (
    <ProductPage title={t('product:nav.home')}>
      {empty ? (
        <section className="border-border border flex h-full min-h-80 flex-col items-center justify-center gap-4 rounded-lg p-8 text-center">
          <span className="border-border border text-primary flex size-14 items-center justify-center rounded-lg">
            <Icons.Home className="size-6" />
          </span>
          <h2 className="text-foreground text-xl font-semibold text-balance">{t('product:empty.home.title')}</h2>
          <p className="text-muted-foreground max-w-md text-sm text-pretty">{t('product:empty.home.description')}</p>
        </section>
      ) : (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <section
            className="border-border border flex flex-col gap-4 rounded-lg p-5 lg:row-span-2"
            aria-labelledby="home-recent"
          >
            <div className="flex items-center gap-2">
              <h2 id="home-recent" className="flex-1 text-base font-semibold">
                {t('product:home.recent')}
              </h2>
              <Button variant="ghost" size="sm" onClick={() => open()}>
                {t('product:home.viewAll')}
                <Icons.ChevronRight />
              </Button>
            </div>
            {recent.isError ? (
              <p className="text-destructive text-sm" role="alert">
                {t('product:home.loadFailed')}
              </p>
            ) : (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {assets.map(asset => (
                  <RecentItem key={asset.id} asset={asset} onOpen={open} />
                ))}
              </ul>
            )}
          </section>

          <section className="border-border border flex flex-col gap-3 rounded-lg p-5" aria-labelledby="home-progress">
            <h2 id="home-progress" className="text-base font-semibold">
              {t('product:home.inProgress')}
            </h2>
            {uploading.length + running.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t('product:home.nothingRunning')}</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {uploading.map(item => (
                  <ProgressRow
                    key={item.key}
                    name={item.name}
                    label={t(item.state === 'uploading' ? 'product:home.uploading' : 'product:activity.status.queued')}
                    percent={item.state === 'queued' ? null : item.percent}
                  />
                ))}
                {running.map(job => (
                  <ProgressRow
                    key={job.id}
                    name={job.assetTitle ?? t('product:activity.deletedAsset')}
                    label={t(`product:activity.status.${job.status}`)}
                    percent={job.status === 'running' ? job.progress : null}
                  />
                ))}
              </ul>
            )}
          </section>

          <section className="border-border border flex flex-col gap-3 rounded-lg p-5" aria-labelledby="home-storage">
            <h2 id="home-storage" className="text-base font-semibold">
              {t('product:home.storage')}
            </h2>
            {usage.data ? (
              <StorageUsage usage={usage.data} />
            ) : (
              <p className={cn('text-sm', usage.isError ? 'text-destructive' : 'text-muted-foreground')}>
                {t(usage.isError ? 'product:home.loadFailed' : 'product:activity.loading')}
              </p>
            )}
          </section>
        </div>
      )}
    </ProductPage>
  )
}

function RecentItem({ asset, onOpen }: { asset: Asset; onOpen(id: string): void }) {
  const { t } = useTranslation(['product'])
  return (
    <li className="flex min-w-0 flex-col gap-1.5" data-status={asset.status}>
      <button
        type="button"
        onClick={() => onOpen(asset.id)}
        aria-label={t('product:library.open', { title: asset.title })}
        className="border-border border focus-visible:ring-ring relative flex aspect-[6/5] items-center justify-center overflow-hidden rounded-md outline-none focus-visible:ring-2"
      >
        <AssetThumbnail asset={asset} />
        {asset.status === 'processing' && (
          <Icons.Loader2 className="bg-background/85 absolute top-2 left-2 size-5 animate-spin rounded-full p-0.5 motion-reduce:animate-none" />
        )}
        {asset.status === 'failed' && (
          <Icons.AlertTriangle className="bg-background/85 text-destructive absolute top-2 left-2 size-5 rounded-full p-0.5" />
        )}
      </button>
      <span className="truncate text-sm font-medium">{asset.title}</span>
      <span className="text-muted-foreground truncate text-xs">
        {t(`product:library.type.${asset.type}`)} · {assetMeta(asset)}
      </span>
    </li>
  )
}

function ProgressRow({ name, label, percent }: { name: string; label: string; percent: number | null }) {
  return (
    <li className="flex flex-col gap-1.5 text-sm">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
        <span className="text-muted-foreground text-xs tabular-nums">
          {label}
          {percent === null ? '' : ` · ${percent}%`}
        </span>
      </div>
      {percent !== null && <Progress value={percent} className="h-1" />}
    </li>
  )
}

function StorageUsage({ usage }: { usage: Usage }) {
  const { t } = useTranslation(['product'])
  const used = usage.byType.filter(entry => entry.bytes > 0)
  return (
    <>
      <p>
        <span className="text-2xl font-semibold tabular-nums" data-testid="home-storage-total">
          {formatBytes(usage.storageBytes)}
        </span>{' '}
        <span className="text-muted-foreground text-sm">{t('product:home.assets', { count: usage.assetCount })}</span>
      </p>
      <div className="bg-muted flex h-2 overflow-hidden rounded-full" aria-hidden>
        {used.map(entry => (
          <span
            key={entry.type}
            className={TYPE_COLOR[entry.type]}
            style={{ width: `${(entry.bytes / usage.storageBytes) * 100}%` }}
          />
        ))}
      </div>
      <ul className="flex flex-col gap-1.5 text-sm">
        {usage.byType.map(entry => (
          <li key={entry.type} className="flex items-center gap-2" data-type={entry.type}>
            <span className={cn('size-2.5 rounded-full', TYPE_COLOR[entry.type])} aria-hidden />
            <span className="flex-1">{t(`product:library.type.${entry.type}`)}</span>
            <span className="text-muted-foreground tabular-nums">
              {entry.count} · {formatBytes(entry.bytes)}
            </span>
          </li>
        ))}
      </ul>
      {usage.trashedCount > 0 && (
        <p className="text-muted-foreground text-xs">{t('product:home.trashNote', { count: usage.trashedCount })}</p>
      )}
    </>
  )
}
