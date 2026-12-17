import type { AssetDetail as AssetDetailData, AssetVersion, Project, Tag } from '@libs/asset-contract'

import { useEffect, useState } from 'react'

import { ASSET_TITLE_MAX_LENGTH, assetMeta, formatBytes, TRASH_RETENTION_DAYS } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import {
  Button,
  Icons,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton
} from '@libs/ui-web'

import { AssetThumbnail } from './asset-card'
import { toggled } from './library-state'
import { useAssetActions, useAssetDetail, useDownloadVersion, useVersionUrl } from './use-library'

const NONE = 'none'

function isThumbnail(version: AssetVersion): boolean {
  return version.kind === 'rendition' && version.params?.['role'] === 'thumbnail'
}

/** 预览原始文件：图片、视频、音频直接用限时链接播放；文档在 M1.2 的编辑器里打开。 */
function Preview({ asset }: { asset: AssetDetailData }) {
  const { t } = useTranslation(['product'])
  const original = asset.versions.find(version => version.kind === 'original') ?? null
  const playable = asset.status !== 'failed' && asset.type !== 'doc'
  const source = useVersionUrl(playable ? asset.id : null, playable ? (original?.id ?? null) : null)
  const url = source.data?.url
  return (
    <div className="glass flex aspect-video items-center justify-center overflow-hidden rounded-[20px]">
      {asset.type === 'image' && url && (
        <img src={url} alt={asset.title} className="size-full object-contain" data-testid="asset-preview" />
      )}
      {asset.type === 'video' && url && (
        <video
          src={url}
          poster={asset.thumbnailUrl ?? undefined}
          controls
          playsInline
          preload="metadata"
          className="size-full bg-black"
          data-testid="asset-preview"
          aria-label={t('product:library.detail.preview', { title: asset.title })}
        />
      )}
      {asset.type === 'audio' && (
        <div className="flex size-full flex-col items-center justify-center gap-3 p-4">
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <AssetThumbnail asset={asset} className="object-contain" />
          </div>
          {url && (
            <audio
              src={url}
              controls
              preload="metadata"
              className="w-full"
              data-testid="asset-preview"
              aria-label={t('product:library.detail.preview', { title: asset.title })}
            />
          )}
        </div>
      )}
      {(asset.type === 'doc' || (!url && asset.type !== 'audio')) && <AssetThumbnail asset={asset} />}
    </div>
  )
}

export interface AssetDetailProps {
  assetId: string | null
  projects: Project[]
  tags: Tag[]
  onClose(): void
  /** 打开另一个资产，例如重复提示里的「已有的那一份」。 */
  onOpen(id: string): void
}

/** 资产详情：从右侧滑出，预览、改名、归类、下载、移入回收站。 */
export function AssetDetail({ assetId, projects, tags, onClose, onOpen }: AssetDetailProps) {
  const { t, i18n } = useTranslation(['product'])
  const detail = useAssetDetail(assetId)
  const actions = useAssetActions()
  const download = useDownloadVersion()
  const asset = detail.data
  const [title, setTitle] = useState('')
  useEffect(() => setTitle(asset?.title ?? ''), [asset?.id, asset?.title])

  const trashed = Boolean(asset?.deletedAt)
  const saveTitle = () => {
    const next = title.trim()
    if (!asset || trashed) return
    if (!next) setTitle(asset.title)
    else if (next !== asset.title) void actions.update({ id: asset.id, title: next })
  }
  const date = (value: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

  return (
    <Sheet open={assetId !== null} onOpenChange={open => !open && onClose()}>
      <SheetContent className="flex w-full flex-col gap-5 overflow-y-auto p-6 sm:max-w-xl" data-testid="asset-detail">
        <SheetHeader className="p-0">
          <SheetTitle>{asset?.title ?? t('product:library.detail.title')}</SheetTitle>
          <SheetDescription>
            {asset ? `${t(`product:library.type.${asset.type}`)} · ${assetMeta(asset)}` : ' '}
          </SheetDescription>
        </SheetHeader>

        {detail.isPending && assetId !== null && <Skeleton className="aspect-video rounded-[20px]" />}
        {detail.isError && (
          <p role="alert" className="text-muted-foreground text-sm">
            {t('product:library.detail.error')}
          </p>
        )}

        {asset && (
          <>
            <Preview asset={asset} />

            {trashed && (
              <p role="status" className="glass-thin text-muted-foreground rounded-[14px] px-4 py-3 text-sm">
                {t('product:library.trash.notice', { days: TRASH_RETENTION_DAYS })}
              </p>
            )}
            {asset.duplicateOfId && (
              <div role="status" className="glass-thin flex items-center gap-3 rounded-[14px] px-4 py-3 text-sm">
                <Icons.Copy className="text-muted-foreground size-4 shrink-0" />
                <span className="text-foreground flex-1">{t('product:library.duplicate.notice')}</span>
                <Button variant="outline" size="sm" onClick={() => onOpen(asset.duplicateOfId as string)}>
                  {t('product:library.duplicate.open')}
                </Button>
              </div>
            )}

            <label className="flex flex-col gap-1.5 text-sm">
              <span className="text-muted-foreground">{t('product:library.detail.name')}</span>
              <Input
                value={title}
                maxLength={ASSET_TITLE_MAX_LENGTH}
                disabled={trashed}
                onChange={event => setTitle(event.target.value)}
                onBlur={saveTitle}
                onKeyDown={event => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                }}
              />
            </label>

            <div className="flex flex-col gap-1.5 text-sm">
              <span className="text-muted-foreground" id="asset-detail-project">
                {t('product:library.project.label')}
              </span>
              <Select
                value={asset.projectId ?? NONE}
                disabled={trashed}
                onValueChange={value => void actions.update({ id: asset.id, projectId: value === NONE ? null : value })}
              >
                <SelectTrigger aria-labelledby="asset-detail-project" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>{t('product:library.project.none')}</SelectItem>
                  {projects.map(project => (
                    <SelectItem key={project.id} value={project.id}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5 text-sm">
              <span className="text-muted-foreground">{t('product:library.tags.label')}</span>
              {tags.length === 0 ? (
                <span className="text-muted-foreground">{t('product:library.tags.empty')}</span>
              ) : (
                <div role="group" aria-label={t('product:library.tags.label')} className="flex flex-wrap gap-1.5">
                  {tags.map(tag => {
                    const on = asset.tagIds.includes(tag.id)
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        aria-pressed={on}
                        disabled={trashed}
                        onClick={() => void actions.update({ id: asset.id, tagIds: toggled(asset.tagIds, tag.id) })}
                        className={cn(
                          'glass text-muted-foreground focus-visible:ring-ring h-7 rounded-full px-3 text-xs font-medium outline-none focus-visible:ring-2 disabled:opacity-50',
                          on && 'bg-primary text-primary-foreground'
                        )}
                      >
                        {tag.name}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <dl className="text-muted-foreground grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
              <dt>{t('product:library.detail.added')}</dt>
              <dd className="text-foreground">{date(asset.createdAt)}</dd>
              <dt>{t('product:library.detail.source')}</dt>
              <dd className="text-foreground">{t(`product:library.source.${asset.source}`)}</dd>
              <dt>{t('product:library.detail.format')}</dt>
              <dd className="text-foreground">{asset.mime}</dd>
            </dl>

            <section className="flex flex-col gap-2">
              <h3 className="text-foreground text-sm font-semibold">{t('product:library.detail.files')}</h3>
              <ul className="flex flex-col gap-1.5">
                {asset.versions
                  .filter(version => !isThumbnail(version))
                  .map(version => (
                    <li
                      key={version.id}
                      className="glass-thin flex items-center gap-3 rounded-[14px] px-4 py-2 text-sm"
                    >
                      <span className="text-foreground flex-1 truncate">
                        {t(`product:library.version.${version.kind}`)}
                        <span className="text-muted-foreground">
                          {' '}
                          · {version.mime} · {formatBytes(version.sizeBytes)}
                        </span>
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void download(asset.id, version.id)}
                        aria-label={t('product:library.detail.downloadVersion', {
                          kind: t(`product:library.version.${version.kind}`)
                        })}
                      >
                        <Icons.Download />
                        {t('product:library.detail.download')}
                      </Button>
                    </li>
                  ))}
              </ul>
            </section>

            <div className="flex justify-end gap-2">
              {trashed ? (
                <Button
                  variant="outline"
                  disabled={actions.pending}
                  onClick={() => void actions.run([asset.id], { type: 'restore' })}
                >
                  <Icons.Undo2 />
                  {t('product:library.trash.restore')}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  disabled={actions.pending}
                  onClick={() => void actions.run([asset.id], { type: 'trash' }).then(onClose)}
                >
                  <Icons.Trash />
                  {t('product:library.trash.move')}
                </Button>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
