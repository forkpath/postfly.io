import type { LibraryLayout } from './library-toolbar'
import type { Asset, AssetBatchAction, SavedView } from '@libs/asset-contract'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { toast } from 'sonner'

import { ApiError } from '@libs/api-core'
import { TRASH_RETENTION_DAYS } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Button, Icons, Skeleton } from '@libs/ui-web'

import { ProductPage } from '../product-shell'
import { AssetCard, AssetRow, ROW_COLUMNS } from './asset-card'
import { AssetDetail } from './asset-detail'
import { BatchBar } from './batch-bar'
import { useLibraryIntent } from './library-intent'
import {
  EMPTY_FILTER,
  EMPTY_SELECTION,
  fromSavedViewFilter,
  isEmptyFilter,
  pruneSelection,
  sameFilter,
  selectAll,
  selectRange,
  toggleSelected,
  toListFilter,
  toSavedViewFilter
} from './library-state'
import { LibraryToolbar } from './library-toolbar'
import { ManageDialog, SaveViewDialog } from './manage-dialog'
import { useAssetActions, useAssetList, useLibraryReferences, useReferenceActions } from './use-library'
import { VirtualGrid } from './virtual-grid'

const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))] gap-x-4 gap-y-5'
// The page runs edge to edge (D-073): the toolbar and the list sit on hairlines; everything else keeps this margin.
const INSET = 'px-5 pt-5 max-md:px-4'
const LAYOUT_KEY = 'postfly.library.layout'
const assetKey = (asset: Asset) => asset.id

function storedLayout(): LibraryLayout {
  try {
    return window.localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}

export interface LibraryPageProps {
  /**
   * An asset to show as soon as the page opens: a link from outside the app (the browser
   * extension's recent list) names it in the address.
   */
  readonly openAssetId?: string | null
  /** Called once that asset's details have been opened, so the caller can drop it from the address. */
  readonly onAssetOpened?: () => void
}

export function LibraryPage({ openAssetId = null, onAssetOpened }: LibraryPageProps = {}) {
  const { t } = useTranslation(['product'])
  const [filter, setFilter] = useState(EMPTY_FILTER)
  const [trashed, setTrashed] = useState(false)
  const [layout, setLayout] = useState<LibraryLayout>('grid')
  const [selection, setSelection] = useState(EMPTY_SELECTION)
  const [openId, setOpenId] = useState<string | null>(null)
  const [managing, setManaging] = useState(false)
  const [savingView, setSavingView] = useState(false)

  // 布局偏好记在本机；首屏先按网格渲染，避免服务端与浏览器输出不一致。
  useEffect(() => setLayout(storedLayout()), [])
  const changeLayout = (next: LibraryLayout) => {
    setLayout(next)
    try {
      window.localStorage.setItem(LAYOUT_KEY, next)
    } catch {
      // 隐私模式下写不进去，只影响下次打开时的默认布局。
    }
  }

  useEffect(() => {
    if (!openAssetId) return
    setTrashed(false)
    setOpenId(openAssetId)
    onAssetOpened?.()
  }, [openAssetId, onAssetOpened])

  // ⌘K 等外部入口发来的请求：打开某个资产的详情，或把筛选换成指定的条件。
  const { intent, clear: clearIntent } = useLibraryIntent()
  useEffect(() => {
    if (!intent) return
    setTrashed(false)
    if (intent.kind === 'asset') {
      setOpenId(intent.assetId)
    } else {
      setFilter({ ...EMPTY_FILTER, ...intent.filter })
      setSelection(EMPTY_SELECTION)
    }
    clearIntent()
  }, [intent, clearIntent])

  const references = useLibraryReferences()
  const referenceActions = useReferenceActions()
  const actions = useAssetActions()

  // 相对时间段按小时取整，同一小时内参数不变，列表不会无故重新加载。
  const hour = Math.floor(Date.now() / 3_600_000)
  const listFilter = useMemo(() => toListFilter(filter, trashed, new Date(hour * 3_600_000)), [filter, trashed, hour])
  const assets = useAssetList(listFilter)
  const items = useMemo(() => assets.data?.pages.flatMap(page => page.items) ?? [], [assets.data])
  const order = useMemo(() => items.map(item => item.id), [items])
  const complete = assets.isSuccess && !assets.hasNextPage

  // 筛选或删除后，已经不在列表里的资产不再算作选中。
  useEffect(() => {
    if (assets.isSuccess) setSelection(current => pruneSelection(current, order))
  }, [assets.isSuccess, order])

  const activeView = useMemo(
    () => references.views.find(view => sameFilter(fromSavedViewFilter(view.filter), filter)) ?? null,
    [references.views, filter]
  )

  // 滚动到底部前自动取下一页；「加载更多」按钮留给键盘和不支持观察器的环境。
  const sentinel = useRef<HTMLDivElement>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = assets
  useEffect(() => {
    const node = sentinel.current
    if (!node || !hasNextPage || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting) && !isFetchingNextPage) void fetchNextPage()
      },
      { rootMargin: '600px' }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  const orderRef = useRef(order)
  orderRef.current = order
  const onSelect = useCallback((id: string, range: boolean) => {
    setSelection(current => (range ? selectRange(current, id, orderRef.current) : toggleSelected(current, id)))
  }, [])
  const onOpen = useCallback((id: string) => setOpenId(id), [])

  // Esc 取消选择；⌘/Ctrl+A 选中当前已加载的全部资产。输入框里的按键不拦截。
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return
      if (event.key === 'Escape') setSelection(EMPTY_SELECTION)
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a' && orderRef.current.length > 0) {
        event.preventDefault()
        setSelection(selectAll(orderRef.current))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const runBatch = async (action: AssetBatchAction) => {
    const ids = [...selection.ids]
    try {
      const applied = await actions.run(ids, action)
      toast.success(t(`product:library.batch.done.${action.type}`, { count: applied.length }))
      if (action.type === 'trash' || action.type === 'restore' || action.type === 'purge') {
        setSelection(EMPTY_SELECTION)
      }
    } catch {
      toast.error(t('product:library.batch.failed'))
    }
  }

  const saveView = async (name: string) => {
    try {
      await referenceActions.createView.mutateAsync({ name, filter: toSavedViewFilter(filter) })
      return 'saved' as const
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        return cause.message.includes('saved_view_limit') ? ('limit' as const) : ('duplicate' as const)
      }
      return 'failed' as const
    }
  }
  const openView = (view: SavedView) => {
    setTrashed(false)
    setFilter(
      activeView?.id === view.id
        ? EMPTY_FILTER
        : fromSavedViewFilter(view.filter, {
            projectIds: new Set(references.projects.map(project => project.id)),
            tagIds: new Set(references.tags.map(tag => tag.id))
          })
    )
  }

  const projectNames = useMemo(
    () => new Map(references.projects.map(project => [project.id, project.name])),
    [references.projects]
  )
  const selecting = selection.ids.size > 0

  return (
    <ProductPage
      flush
      title={t('product:library.title')}
      subtitle={complete && items.length > 0 ? t('product:library.count', { count: items.length }) : undefined}
    >
      <div className="flex flex-col pb-24">
        <LibraryToolbar
          filter={filter}
          onFilter={setFilter}
          trashed={trashed}
          onTrashed={next => {
            setTrashed(next)
            setSelection(EMPTY_SELECTION)
          }}
          layout={layout}
          onLayout={changeLayout}
          projects={references.projects}
          tags={references.tags}
          views={references.views}
          activeViewId={activeView?.id ?? null}
          onOpenView={openView}
          onDeleteView={view => referenceActions.deleteView.mutate({ id: view.id })}
          onSaveView={() => setSavingView(true)}
          onManage={() => setManaging(true)}
        />

        {trashed && (
          <p role="status" className="border-border text-muted-foreground border-b px-5 py-2.5 text-[13px] max-md:px-4">
            {t('product:library.trash.notice', { days: TRASH_RETENTION_DAYS })}
          </p>
        )}

        {assets.isPending && (
          <div className={cn(GRID, INSET)} aria-busy="true">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="aspect-[6/5] rounded-lg" />
            ))}
          </div>
        )}

        {assets.isError && (
          <div className="flex min-h-60 flex-col items-center justify-center gap-4 p-8" role="alert">
            <p className="text-muted-foreground text-sm">{t('product:library.error')}</p>
            <Button variant="outline" size="sm" onClick={() => void assets.refetch()}>
              {t('product:library.retry')}
            </Button>
          </div>
        )}

        {assets.isSuccess && items.length === 0 && (
          <div className="flex min-h-80 flex-col items-center justify-center gap-3 p-8 text-center">
            <span className="text-muted-foreground flex size-10 items-center justify-center">
              {trashed ? <Icons.Trash className="size-6" /> : <Icons.Upload className="size-6" />}
            </span>
            {trashed ? (
              <p className="text-muted-foreground text-sm">{t('product:library.trash.empty')}</p>
            ) : isEmptyFilter(filter) ? (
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

        {items.length > 0 && layout === 'grid' && (
          <VirtualGrid items={items} itemKey={assetKey} className={cn(GRID, INSET)} data-testid="library-grid">
            {asset => (
              <AssetCard
                asset={asset}
                selected={selection.ids.has(asset.id)}
                selecting={selecting}
                onOpen={onOpen}
                onSelect={onSelect}
              />
            )}
          </VirtualGrid>
        )}
        {items.length > 0 && layout === 'list' && (
          <div
            role="presentation"
            data-testid="library-list-header"
            className="border-border text-muted-foreground flex h-8 shrink-0 items-center gap-3 border-b px-5 text-[11px] font-semibold tracking-wider uppercase max-md:px-4"
          >
            <span className="flex-1 pl-7">{t('product:library.columns.name')}</span>
            <span className={ROW_COLUMNS.project}>{t('product:library.columns.project')}</span>
            <span className={ROW_COLUMNS.added}>{t('product:library.columns.added')}</span>
          </div>
        )}
        {items.length > 0 && layout === 'list' && (
          <VirtualGrid items={items} itemKey={assetKey} className="grid grid-cols-1" data-testid="library-list">
            {asset => (
              <AssetRow
                asset={asset}
                selected={selection.ids.has(asset.id)}
                selecting={selecting}
                onOpen={onOpen}
                onSelect={onSelect}
                projectName={asset.projectId ? (projectNames.get(asset.projectId) ?? null) : null}
              />
            )}
          </VirtualGrid>
        )}

        <div ref={sentinel} aria-hidden />
        {assets.hasNextPage && (
          <Button
            variant="outline"
            className="mt-5 self-center"
            disabled={assets.isFetchingNextPage}
            onClick={() => void assets.fetchNextPage()}
          >
            {assets.isFetchingNextPage && <Icons.Loader2 className="animate-spin motion-reduce:animate-none" />}
            {t('product:library.loadMore')}
          </Button>
        )}
      </div>

      <BatchBar
        count={selection.ids.size}
        trashed={trashed}
        pending={actions.pending}
        projects={references.projects}
        tags={references.tags}
        onAction={action => void runBatch(action)}
        onSelectAll={() => setSelection(selectAll(order))}
        onClear={() => setSelection(EMPTY_SELECTION)}
      />
      <AssetDetail
        assetId={openId}
        projects={references.projects}
        tags={references.tags}
        siblings={items}
        onClose={() => setOpenId(null)}
        onOpen={setOpenId}
      />
      <ManageDialog open={managing} onOpenChange={setManaging} projects={references.projects} tags={references.tags} />
      <SaveViewDialog open={savingView} onOpenChange={setSavingView} onSave={saveView} />
    </ProductPage>
  )
}
