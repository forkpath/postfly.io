import type { MouseEvent } from 'react'
import type { Asset, AssetType } from '@libs/asset-contract'

import { memo } from 'react'

import { assetMeta, formatDuration } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Badge, Checkbox, Icons } from '@libs/ui-web'

export const TYPE_ICON: Record<AssetType, typeof Icons.Image> = {
  image: Icons.Image,
  video: Icons.Video,
  audio: Icons.Music,
  doc: Icons.FileText
}

export interface AssetItemProps {
  asset: Asset
  selected: boolean
  /** 已有选中项时，单击卡片是继续选择而不是打开详情。 */
  selecting: boolean
  onOpen(id: string): void
  onSelect(id: string, range: boolean): void
}

function useItemHandlers({ asset, selecting, onOpen, onSelect }: AssetItemProps) {
  return {
    onClick: (event: MouseEvent) => {
      if (event.shiftKey) onSelect(asset.id, true)
      else if (selecting || event.metaKey || event.ctrlKey) onSelect(asset.id, false)
      else onOpen(asset.id)
    },
    onCheck: (event: MouseEvent) => {
      event.stopPropagation()
      onSelect(asset.id, event.shiftKey)
    }
  }
}

/** 缩略图；没有缩略图（文档、处理中、生成失败）时用类型图标占位。 */
export function AssetThumbnail({ asset, className }: { asset: Asset; className?: string }) {
  const TypeIcon = TYPE_ICON[asset.type]
  return asset.thumbnailUrl ? (
    <img
      src={asset.thumbnailUrl}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      className={cn('size-full object-cover', className)}
    />
  ) : (
    <TypeIcon className="text-muted-foreground size-8" aria-hidden />
  )
}

/** 徽标压在缩略图上：用接近不透明的底色，深色或浅色图片上都看得清。 */
const ON_IMAGE = 'bg-background/85 text-foreground backdrop-blur-sm'

function StatusBadges({ asset }: { asset: Asset }) {
  const { t } = useTranslation(['product'])
  return (
    <>
      {asset.status !== 'ready' && (
        <Badge
          variant={asset.status === 'failed' ? 'destructive' : 'secondary'}
          className={cn('gap-1', asset.status !== 'failed' && ON_IMAGE)}
        >
          {asset.status === 'processing' && (
            <Icons.Loader2 className="size-3 animate-spin motion-reduce:animate-none" />
          )}
          {t(`product:library.status.${asset.status}`)}
        </Badge>
      )}
      {asset.duplicateOfId && (
        <Badge variant="secondary" className={cn('gap-1', ON_IMAGE)} title={t('product:library.duplicate.hint')}>
          <Icons.Copy className="size-3" />
          {t('product:library.duplicate.badge')}
        </Badge>
      )}
    </>
  )
}

export const AssetCard = memo(function AssetCard(props: AssetItemProps) {
  const { asset, selected } = props
  const { t } = useTranslation(['product'])
  const { onClick, onCheck } = useItemHandlers(props)
  return (
    <article
      className="group flex flex-col gap-2 [contain-intrinsic-size:auto_13rem] [content-visibility:auto]"
      data-status={asset.status}
      data-selected={selected}
    >
      <div
        className={cn(
          'glass relative flex aspect-[6/5] items-center justify-center overflow-hidden rounded-[20px]',
          selected && 'ring-primary ring-2'
        )}
      >
        <AssetThumbnail asset={asset} />
        <button
          type="button"
          onClick={onClick}
          aria-label={t('product:library.open', { title: asset.title })}
          className="focus-visible:ring-ring absolute inset-0 rounded-[20px] outline-none focus-visible:ring-2"
        />
        <Checkbox
          checked={selected}
          onClick={onCheck}
          aria-label={t('product:library.select', { title: asset.title })}
          className={cn(
            'bg-background/80 absolute top-2.5 right-2.5 size-5 rounded-md opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100',
            (selected || props.selecting) && 'opacity-100'
          )}
        />
        {asset.type !== 'image' && asset.durationMs !== null && (
          <span className="bg-foreground/80 text-background pointer-events-none absolute right-2 bottom-2 rounded-md px-1.5 py-0.5 font-mono text-xs tabular-nums">
            {formatDuration(asset.durationMs)}
          </span>
        )}
        <div className="pointer-events-none absolute top-2 left-2 flex flex-col items-start gap-1">
          <StatusBadges asset={asset} />
        </div>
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
})

export const AssetRow = memo(function AssetRow(props: AssetItemProps & { projectName: string | null }) {
  const { asset, selected, projectName } = props
  const { t, i18n } = useTranslation(['product'])
  const { onClick, onCheck } = useItemHandlers(props)
  return (
    <article
      className={cn(
        'glass relative flex h-16 items-center gap-3 rounded-[16px] px-3 [contain-intrinsic-size:auto_4rem] [content-visibility:auto]',
        selected && 'ring-primary ring-2'
      )}
      data-status={asset.status}
      data-selected={selected}
    >
      <button
        type="button"
        onClick={onClick}
        aria-label={t('product:library.open', { title: asset.title })}
        className="focus-visible:ring-ring absolute inset-0 rounded-[16px] outline-none focus-visible:ring-2"
      />
      <Checkbox
        checked={selected}
        onClick={onCheck}
        aria-label={t('product:library.select', { title: asset.title })}
        className="relative size-5 rounded-md"
      />
      <span className="glass-thin pointer-events-none flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-[10px] [&>svg]:size-5">
        <AssetThumbnail asset={asset} />
      </span>
      <div className="pointer-events-none min-w-0 flex-1">
        <h3 className="text-foreground truncate text-sm font-medium">{asset.title}</h3>
        <p className="text-muted-foreground truncate text-xs">
          {t(`product:library.type.${asset.type}`)} · {assetMeta(asset)}
        </p>
      </div>
      <div className="pointer-events-none flex items-center gap-1">
        <StatusBadges asset={asset} />
      </div>
      <span className="text-muted-foreground pointer-events-none w-32 truncate text-sm max-lg:hidden">
        {projectName ?? t('product:library.project.none')}
      </span>
      <time
        dateTime={asset.createdAt}
        className="text-muted-foreground pointer-events-none w-28 text-right text-sm tabular-nums max-md:hidden"
      >
        {new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(asset.createdAt))}
      </time>
    </article>
  )
})
