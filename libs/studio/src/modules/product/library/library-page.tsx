import type { Asset, AssetType } from '@libs/asset-contract'

import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'

import { contentKeys, contentRequests, useApiClient } from '@libs/api-client'
import { assetMeta, formatDuration } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Badge, Button, Icons, Skeleton } from '@libs/ui-web'

import { ProductPage, useWorkspaceId } from '../product-shell'

const FILTERS = ['all', 'video', 'image', 'audio', 'doc'] as const
type Filter = (typeof FILTERS)[number]

const PAGE_SIZE = 40
/** 实时推送接入 Library 之前，列表里有处理中的资产时每 2 秒刷新一次。 */
const PROCESSING_REFETCH_MS = 2000

const TYPE_ICON: Record<AssetType, typeof Icons.Image> = {
  image: Icons.Image,
  video: Icons.Video,
  audio: Icons.Music,
  doc: Icons.FileText
}

export function LibraryPage() {
  const { t } = useTranslation(['product'])
  const api = useApiClient()
  const organizationId = useWorkspaceId()
  const [filter, setFilter] = useState<Filter>('all')
  const type = filter === 'all' ? undefined : filter

  const assets = useInfiniteQuery({
    queryKey: [...contentKeys.assets(organizationId), 'infinite', { type }],
    queryFn: ({ pageParam }) =>
      contentRequests.listAssets(api, {
        organizationId,
        types: type ? [type] : undefined,
        limit: PAGE_SIZE,
        cursor: pageParam
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: page => page.nextCursor ?? undefined,
    refetchInterval: query =>
      query.state.data?.pages.some(page => page.items.some(asset => asset.status === 'processing'))
        ? PROCESSING_REFETCH_MS
        : false
  })
  const items = assets.data?.pages.flatMap(page => page.items) ?? []
  const complete = assets.isSuccess && !assets.hasNextPage

  return (
    <ProductPage
      title={t('product:library.title')}
      subtitle={complete && items.length > 0 ? t('product:library.count', { count: items.length }) : undefined}
    >
      <div className="flex flex-col gap-4 pb-6">
        <div
          role="tablist"
          aria-label={t('product:library.title')}
          className="glass flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full p-1"
        >
          {FILTERS.map(value => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={filter === value}
              onClick={() => setFilter(value)}
              className={cn(
                'text-muted-foreground hover:text-foreground focus-visible:ring-ring h-8 shrink-0 rounded-full px-3.5 text-sm font-medium outline-none focus-visible:ring-2',
                filter === value && 'glass-thin text-foreground'
              )}
            >
              {t(`product:library.filter.${value}`)}
            </button>
          ))}
        </div>

        {assets.isPending && (
          <div className={GRID} aria-busy="true">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="aspect-[6/5] rounded-[20px]" />
            ))}
          </div>
        )}

        {assets.isError && (
          <div
            className="glass flex min-h-60 flex-col items-center justify-center gap-4 rounded-[20px] p-8"
            role="alert"
          >
            <p className="text-muted-foreground text-sm">{t('product:library.error')}</p>
            <Button variant="outline" size="sm" onClick={() => void assets.refetch()}>
              {t('product:library.retry')}
            </Button>
          </div>
        )}

        {assets.isSuccess && items.length === 0 && (
          <div className="glass flex min-h-80 flex-col items-center justify-center gap-3 rounded-[20px] p-8 text-center">
            <span className="glass-thin text-primary flex size-14 items-center justify-center rounded-[20px]">
              <Icons.Upload className="size-6" />
            </span>
            {filter === 'all' ? (
              <>
                <h2 className="text-foreground text-xl font-semibold">{t('product:library.empty.title')}</h2>
                <p className="text-muted-foreground max-w-md text-sm text-pretty">
                  {t('product:library.empty.description')}
                </p>
              </>
            ) : (
              <p className="text-muted-foreground text-sm">{t('product:library.empty.filtered')}</p>
            )}
          </div>
        )}

        {items.length > 0 && (
          <ul className={GRID} data-testid="library-grid">
            {items.map(asset => (
              <li key={asset.id}>
                <AssetCard asset={asset} />
              </li>
            ))}
          </ul>
        )}

        {assets.hasNextPage && (
          <Button
            variant="outline"
            className="self-center"
            disabled={assets.isFetchingNextPage}
            onClick={() => void assets.fetchNextPage()}
          >
            {assets.isFetchingNextPage && <Icons.Loader2 className="animate-spin motion-reduce:animate-none" />}
            {t('product:library.loadMore')}
          </Button>
        )}
      </div>
    </ProductPage>
  )
}

const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] gap-4'

function AssetCard({ asset }: { asset: Asset }) {
  const { t } = useTranslation(['product'])
  const TypeIcon = TYPE_ICON[asset.type]
  return (
    <article className="flex flex-col gap-2" data-status={asset.status}>
      {/* 缩略图在 M1.1 随衍生版本一起接入；M0 先用类型图标占位。 */}
      <div className="glass text-muted-foreground relative flex aspect-[6/5] items-center justify-center overflow-hidden rounded-[20px]">
        <TypeIcon className="size-8" aria-hidden />
        {asset.type !== 'image' && asset.durationMs !== null && (
          <span className="bg-foreground/80 text-background absolute right-2 bottom-2 rounded-md px-1.5 py-0.5 font-mono text-xs tabular-nums">
            {formatDuration(asset.durationMs)}
          </span>
        )}
        {asset.status !== 'ready' && (
          <Badge
            variant={asset.status === 'failed' ? 'destructive' : 'secondary'}
            className="absolute top-2 left-2 gap-1"
          >
            {asset.status === 'processing' && (
              <Icons.Loader2 className="size-3 animate-spin motion-reduce:animate-none" />
            )}
            {t(`product:library.status.${asset.status}`)}
          </Badge>
        )}
      </div>
      <div className="px-1">
        <h3 className="text-foreground truncate text-sm font-medium" title={asset.title}>
          {asset.title}
        </h3>
        <p className="text-muted-foreground truncate text-xs">
          {t(`product:library.type.${asset.type}`)} · {assetMeta(asset)}
        </p>
      </div>
    </article>
  )
}
