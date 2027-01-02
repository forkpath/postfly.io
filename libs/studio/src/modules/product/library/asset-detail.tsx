import type { Asset, AssetDetail as AssetDetailData, AssetVersion, Project, Tag } from '@libs/asset-contract'

import { useCallback, useEffect, useRef, useState } from 'react'

import { ASSET_TITLE_MAX_LENGTH, assetMeta, DOC_MIME, formatBytes, TRASH_RETENTION_DAYS } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Icons,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton
} from '@libs/ui-web'

import { GoLink } from '../../../common/components/go-link'
import { pathsConfig } from '../../../config/paths'
import { AssetThumbnail } from './asset-card'
import { toggled } from './library-state'
import { useAssetActions, useAssetDetail, useDownloadVersion, useVersionUrl } from './use-library'

const NONE = 'none'

const roleOf = (version: AssetVersion) => (version.kind === 'rendition' ? version.params?.['role'] : undefined)

/** 缩略图和预览版本是给界面自己用的，不出现在「文件」列表里。 */
function isInternal(version: AssetVersion): boolean {
  const role = roleOf(version)
  return role === 'thumbnail' || role === 'preview'
}

/** 预览版本转出来之前，每隔这么久看一次；最多等这么久。 */
export const PREVIEW_POLL_MS = 4000
export const PREVIEW_WAIT_MS = 10 * 60 * 1000

/**
 * 预览：图片用原图；视频、音频优先用入库后转出的预览版本（各种浏览器都能播、能拖动），
 * 还没转出来时先播原始文件。原始文件播不了就提示正在准备，并等预览版本出现；文档在 M1.2 的编辑器里打开。
 */
function Preview({ asset, onRefresh }: { asset: AssetDetailData; onRefresh(): void }) {
  const { t } = useTranslation(['product'])
  const original = asset.versions.find(version => version.kind === 'original') ?? null
  const media = asset.type === 'video' || asset.type === 'audio'
  const previews = media ? asset.versions.filter(candidate => roleOf(candidate) === 'preview') : []
  const preview = previews[previews.length - 1] ?? null
  // 已经开始播放的版本不中途换掉：预览版本这时才转好的话，下次打开再用。
  const [playing, setPlaying] = useState<string | null>(null)
  const version = (playing === original?.id ? original : null) ?? preview ?? original
  const playable = asset.status !== 'failed' && asset.type !== 'doc'
  const source = useVersionUrl(playable ? asset.id : null, playable ? (version?.id ?? null) : null)
  // 记下播不了的是哪个版本：换成预览版本后自动重新尝试。
  const [broken, setBroken] = useState<string | null>(null)
  const failed = version !== null && broken === version.id
  const url = failed ? undefined : source.data?.url
  const waiting = failed && media && preview === null
  // 视频入库后都会转一个预览版本：刚入库的视频、或原始文件播不了时，隔几秒看一次它转好了没有。
  const fresh = asset.type === 'video' && Date.now() - Date.parse(asset.createdAt) < PREVIEW_WAIT_MS
  const expecting = playable && media && preview === null && (waiting || fresh)
  useEffect(() => {
    if (!expecting) return
    const started = Date.now()
    const timer = setInterval(() => {
      if (Date.now() - started > PREVIEW_WAIT_MS) clearInterval(timer)
      else onRefresh()
    }, PREVIEW_POLL_MS)
    return () => clearInterval(timer)
  }, [expecting, onRefresh])
  const onError = () => setBroken(version?.id ?? null)
  const label = t('product:library.detail.preview', { title: asset.title })
  const notice = failed && (
    <p role="status" className="text-muted-foreground px-4 text-center text-sm">
      {t(waiting ? 'product:library.detail.previewPending' : 'product:library.detail.previewUnavailable')}
    </p>
  )
  return (
    <div className="flex size-full min-h-0 items-center justify-center overflow-hidden" data-testid="asset-stage-media">
      {asset.type === 'image' && url && (
        <img src={url} alt={asset.title} className="size-full object-contain" data-testid="asset-preview" />
      )}
      {asset.type === 'video' && url && (
        <video
          key={version?.id}
          src={url}
          poster={asset.thumbnailUrl ?? undefined}
          controls
          playsInline
          preload="metadata"
          onError={onError}
          onPlaying={() => setPlaying(version?.id ?? null)}
          className="size-full bg-black object-contain"
          data-testid="asset-preview"
          data-version={version === original ? 'original' : 'preview'}
          aria-label={label}
        />
      )}
      {asset.type === 'audio' && (
        <div className="flex size-full flex-col items-center justify-center gap-3 p-4">
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <AssetThumbnail asset={asset} className="object-contain" />
          </div>
          {url && (
            <audio
              key={version?.id}
              src={url}
              controls
              preload="metadata"
              onError={onError}
              className="w-full"
              data-testid="asset-preview"
              data-version={version === original ? 'original' : 'preview'}
              aria-label={label}
            />
          )}
          {notice}
        </div>
      )}
      {asset.type === 'video' && failed && (
        <div className="flex size-full flex-col items-center justify-center gap-3 p-4">
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <AssetThumbnail asset={asset} className="object-contain" />
          </div>
          {notice}
        </div>
      )}
      {(asset.type === 'doc' || (!url && !media)) && <AssetThumbnail asset={asset} />}
      {asset.type === 'video' && !url && !failed && <AssetThumbnail asset={asset} />}
    </div>
  )
}

export interface AssetDetailProps {
  assetId: string | null
  projects: Project[]
  tags: Tag[]
  /** 当前视图里按顺序排好的资产：有了它就能上一个、下一个地翻，底部也有一排缩略图。 */
  siblings?: readonly Asset[]
  onClose(): void
  /** 打开另一个资产，例如重复提示里的「已有的那一份」，或者翻到相邻的一个。 */
  onOpen(id: string): void
}

/** 详情面板开着还是收起，按设备记住。 */
export const VIEWER_INFO_KEY = 'postfly.viewer.info'
/** 底部缩略图只画当前这个前后各这么多个，资产很多时也不卡。 */
const FILMSTRIP_REACH = 30

const readInfoOpen = () => {
  try {
    return window.localStorage.getItem(VIEWER_INFO_KEY) !== 'closed'
  } catch {
    return true
  }
}

/** 正在输入文字、或焦点在播放器上时，方向键和字母键留给它们自己。 */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'VIDEO', 'AUDIO'].includes(target.tagName)
}

const stageButton =
  'glass-on-media focus-visible:ring-ring absolute top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full opacity-80 transition-opacity outline-none hover:opacity-100 focus-visible:ring-2 disabled:hidden [&_svg]:size-5'
const barButton =
  'text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-ring flex size-8 shrink-0 items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-2 [&_svg]:size-4'

/**
 * 资产查看器：占满窗口，资产本身在中间的舞台上；左右翻页（按钮、方向键、底部缩略图），
 * F 进入全屏只看资产，Esc 先退出全屏再关闭；改名、归类、下载在右侧可以收起的详情面板里。
 */
export function AssetDetail({ assetId, projects, tags, siblings = [], onClose, onOpen }: AssetDetailProps) {
  const { t, i18n } = useTranslation(['product'])
  const detail = useAssetDetail(assetId)
  const { refetch } = detail
  const refresh = useCallback(() => void refetch(), [refetch])
  const actions = useAssetActions()
  const download = useDownloadVersion()
  const asset = detail.data
  const [title, setTitle] = useState('')
  useEffect(() => setTitle(asset?.title ?? ''), [asset?.id, asset?.title])

  const [infoOpen, setInfoOpen] = useState(true)
  useEffect(() => setInfoOpen(readInfoOpen()), [])
  const toggleInfo = useCallback(() => {
    setInfoOpen(open => {
      try {
        window.localStorage.setItem(VIEWER_INFO_KEY, open ? 'closed' : 'open')
      } catch {
        // 存不了就只在这次打开期间有效。
      }
      return !open
    })
  }, [])

  const [fullscreen, setFullscreen] = useState(false)
  const enterFullscreen = useCallback(() => {
    setFullscreen(true)
    // 浏览器或窗口的原生全屏是锦上添花：被拒绝时，界面内的全屏照样生效。
    void document.documentElement.requestFullscreen?.().catch(() => undefined)
  }, [])
  const exitFullscreen = useCallback(() => {
    setFullscreen(false)
    if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined)
  }, [])
  useEffect(() => {
    // 用系统的方式退出原生全屏（例如浏览器自己处理的 Esc）时，界面跟着退出。
    const sync = () => {
      if (!document.fullscreenElement) setFullscreen(false)
    }
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  useEffect(() => {
    if (assetId === null && fullscreen) exitFullscreen()
  }, [assetId, fullscreen, exitFullscreen])

  const index = assetId === null ? -1 : siblings.findIndex(sibling => sibling.id === assetId)
  // 详情还在路上时，标题先用列表里已有的：翻页时标题不闪。
  const known = asset ?? (index >= 0 ? siblings[index] : undefined)
  const previous = index > 0 ? siblings[index - 1] : undefined
  const next = index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : undefined
  const strip = index < 0 ? [] : siblings.slice(Math.max(0, index - FILMSTRIP_REACH), index + FILMSTRIP_REACH + 1)
  const currentThumb = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    currentThumb.current?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
  }, [assetId])

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return
    if (event.key === 'ArrowLeft' && previous) onOpen(previous.id)
    else if (event.key === 'ArrowRight' && next) onOpen(next.id)
    else if (event.key === 'f' || event.key === 'F') (fullscreen ? exitFullscreen : enterFullscreen)()
    else if (event.key === 'i' || event.key === 'I') toggleInfo()
    else return
    event.preventDefault()
  }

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
    <Dialog open={assetId !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent
        fullWindow
        showCloseButton={false}
        data-testid="asset-detail"
        data-fullscreen={fullscreen}
        onKeyDown={onKeyDown}
        onEscapeKeyDown={event => {
          // Esc 先退出全屏；再按一次才关闭查看器。
          if (!fullscreen) return
          event.preventDefault()
          exitFullscreen()
        }}
      >
        <header
          className={cn('border-border flex h-13 shrink-0 items-center gap-3 border-b px-3', fullscreen && 'hidden')}
        >
          <button type="button" className={barButton} onClick={onClose} aria-label={t('product:library.viewer.close')}>
            <Icons.ArrowLeft />
          </button>
          <div className="flex min-w-0 flex-1 items-baseline gap-3">
            <DialogTitle className="truncate text-[15px] font-semibold">
              {known?.title ?? t('product:library.detail.title')}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground shrink-0 text-[13px] whitespace-nowrap max-sm:hidden">
              {known ? `${t(`product:library.type.${known.type}`)} · ${assetMeta(known)}` : ' '}
            </DialogDescription>
          </div>
          {index >= 0 && siblings.length > 1 && (
            <span
              className="text-muted-foreground shrink-0 text-[13px] whitespace-nowrap tabular-nums"
              data-testid="asset-position"
            >
              {t('product:library.viewer.position', { index: index + 1, total: siblings.length })}
            </span>
          )}
          <button
            type="button"
            className={barButton}
            onClick={enterFullscreen}
            aria-label={t('product:library.viewer.fullscreen')}
            title={`${t('product:library.viewer.fullscreen')} (F)`}
          >
            <Icons.Maximize2 />
          </button>
          <button
            type="button"
            className={cn(barButton, infoOpen && 'bg-muted text-foreground')}
            onClick={toggleInfo}
            aria-pressed={infoOpen}
            aria-label={t('product:library.viewer.details')}
            title={`${t('product:library.viewer.details')} (I)`}
          >
            <Icons.PanelRight />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 max-md:flex-col max-md:overflow-y-auto">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col max-md:min-h-[55dvh] max-md:flex-none">
            <div
              data-testid="asset-stage"
              className={cn('relative min-h-0 flex-1', fullscreen ? 'bg-black' : 'bg-muted/40 p-6 max-md:p-3')}
            >
              {detail.isPending && assetId !== null && <Skeleton className="size-full rounded-lg" />}
              {detail.isError && (
                <p role="alert" className="text-muted-foreground flex size-full items-center justify-center text-sm">
                  {t('product:library.detail.error')}
                </p>
              )}
              {asset && <Preview key={asset.id} asset={asset} onRefresh={refresh} />}
              <button
                type="button"
                className={cn(stageButton, 'left-4')}
                disabled={!previous}
                onClick={() => previous && onOpen(previous.id)}
                aria-label={t('product:library.viewer.previous')}
              >
                <Icons.ChevronLeft />
              </button>
              <button
                type="button"
                className={cn(stageButton, 'right-4')}
                disabled={!next}
                onClick={() => next && onOpen(next.id)}
                aria-label={t('product:library.viewer.next')}
              >
                <Icons.ChevronRight />
              </button>
              {fullscreen && (
                <button
                  type="button"
                  className={cn(stageButton, 'top-4 right-4 translate-y-0')}
                  onClick={exitFullscreen}
                  aria-label={t('product:library.viewer.exitFullscreen')}
                  title={`${t('product:library.viewer.exitFullscreen')} (Esc)`}
                >
                  <Icons.Minimize2 />
                </button>
              )}
            </div>
            {strip.length > 1 && !fullscreen && (
              <div
                role="group"
                aria-label={t('product:library.viewer.filmstrip')}
                data-testid="asset-filmstrip"
                className="border-border flex h-18 shrink-0 items-center gap-1.5 overflow-x-auto border-t px-4"
              >
                {strip.map(sibling => {
                  const current = sibling.id === assetId
                  return (
                    <button
                      key={sibling.id}
                      ref={current ? currentThumb : undefined}
                      type="button"
                      aria-label={sibling.title}
                      aria-current={current ? 'true' : undefined}
                      title={sibling.title}
                      onClick={() => onOpen(sibling.id)}
                      className={cn(
                        'bg-muted focus-visible:ring-ring flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md opacity-60 transition-opacity outline-none hover:opacity-100 focus-visible:ring-2 [&_svg]:size-5',
                        current && 'ring-foreground opacity-100 ring-2'
                      )}
                    >
                      <AssetThumbnail asset={sibling} />
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {infoOpen && !fullscreen && (
            <aside
              data-testid="asset-info"
              className="border-border flex w-90 shrink-0 flex-col gap-5 overflow-y-auto border-l p-5 max-md:w-full max-md:overflow-visible max-md:border-t max-md:border-l-0"
            >
              {asset && (
                <>
                  {asset.mime === DOC_MIME && !trashed && (
                    <Button asChild variant="outline" size="sm" className="self-start">
                      <GoLink href={pathsConfig.doc(asset.id)}>
                        <Icons.PenLine className="size-4" />
                        {t('product:studio.openInStudio')}
                      </GoLink>
                    </Button>
                  )}

                  {trashed && (
                    <p
                      role="status"
                      className="border-border border text-muted-foreground rounded-md px-4 py-3 text-sm"
                    >
                      {t('product:library.trash.notice', { days: TRASH_RETENTION_DAYS })}
                    </p>
                  )}
                  {asset.duplicateOfId && (
                    <div
                      role="status"
                      className="border-border border flex items-center gap-3 rounded-md px-4 py-3 text-sm"
                    >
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
                      onValueChange={value =>
                        void actions.update({ id: asset.id, projectId: value === NONE ? null : value })
                      }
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
                              onClick={() =>
                                void actions.update({ id: asset.id, tagIds: toggled(asset.tagIds, tag.id) })
                              }
                              className={cn(
                                'border-border border text-muted-foreground focus-visible:ring-ring h-7 rounded-full px-3 text-xs font-medium outline-none focus-visible:ring-2 disabled:opacity-50',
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
                    {asset.sourceUrl && /^https?:\/\//i.test(asset.sourceUrl) && (
                      <>
                        <dt>{t('product:library.detail.sourcePage')}</dt>
                        <dd className="min-w-0">
                          <a
                            href={asset.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={asset.sourceUrl}
                            className="text-primary block truncate underline-offset-4 hover:underline"
                            data-testid="asset-source-page"
                          >
                            {asset.sourceTitle || asset.sourceUrl}
                          </a>
                        </dd>
                      </>
                    )}
                    <dt>{t('product:library.detail.format')}</dt>
                    <dd className="text-foreground">{asset.mime}</dd>
                  </dl>

                  <section className="flex flex-col gap-2">
                    <h3 className="text-foreground text-sm font-semibold">{t('product:library.detail.files')}</h3>
                    <ul className="flex flex-col gap-1.5">
                      {asset.versions
                        .filter(version => !isInternal(version))
                        .map(version => (
                          <li
                            key={version.id}
                            className="border-border border flex items-center gap-3 rounded-md px-4 py-2 text-sm"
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
            </aside>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
