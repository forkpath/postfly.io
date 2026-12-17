import type { ReactNode } from 'react'
import type { LibraryFilter } from './library-state'
import type { Project, SavedView, Tag } from '@libs/asset-contract'

import { useEffect, useRef, useState } from 'react'

import { ASSET_TYPES, NO_PROJECT, SAVED_VIEW_RANGES } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icons,
  Input
} from '@libs/ui-web'

import { isEmptyFilter, toggled } from './library-state'

export type LibraryLayout = 'grid' | 'list'

/** 停止输入这么久之后才去搜索。再长，从敲完到看到结果就超过半秒（验收 M1.1-A6）。 */
const SEARCH_DEBOUNCE_MS = 150
const ANY = 'any'

const chip =
  'text-muted-foreground hover:text-foreground focus-visible:ring-ring flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium outline-none focus-visible:ring-2'
const chipOn = 'glass-thin text-foreground'

function FilterMenu({
  label,
  value,
  icon,
  children
}: {
  label: string
  /** 当前取值的简短说明；为空表示未设置。 */
  value: string | null
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={cn(chip, 'glass', value && 'text-foreground')} aria-label={label}>
          {icon}
          <span className="max-w-40 truncate">{value ?? label}</span>
          <Icons.ChevronDown className="size-3.5 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-56 overflow-y-auto">
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export interface LibraryToolbarProps {
  filter: LibraryFilter
  onFilter(next: LibraryFilter): void
  trashed: boolean
  onTrashed(next: boolean): void
  layout: LibraryLayout
  onLayout(next: LibraryLayout): void
  projects: Project[]
  tags: Tag[]
  views: SavedView[]
  activeViewId: string | null
  onOpenView(view: SavedView): void
  onDeleteView(view: SavedView): void
  onSaveView(): void
  onManage(): void
}

export function LibraryToolbar(props: LibraryToolbarProps) {
  const { filter, onFilter, trashed, layout, projects, tags, views } = props
  const { t } = useTranslation(['product'])

  // 输入框即时响应，筛选条件在停止输入后才更新，避免每个字符都请求一次。
  const [query, setQuery] = useState(filter.q)
  useEffect(() => setQuery(filter.q), [filter.q])
  // 计时结束时用当时最新的筛选条件：等待期间点了别的条件（比如类型），不能被输入前的旧条件盖掉。
  const latest = useRef({ filter, onFilter })
  useEffect(() => {
    latest.current = { filter, onFilter }
  })
  useEffect(() => {
    if (query === latest.current.filter.q) return
    const timer = setTimeout(() => {
      const current = latest.current
      if (query !== current.filter.q) current.onFilter({ ...current.filter, q: query })
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])

  const project =
    filter.projectId === null
      ? null
      : filter.projectId === NO_PROJECT
        ? t('product:library.project.none')
        : (projects.find(item => item.id === filter.projectId)?.name ?? null)
  const tagSummary =
    filter.tagIds.length === 0
      ? null
      : filter.tagIds.length === 1
        ? (tags.find(tag => tag.id === filter.tagIds[0])?.name ?? null)
        : t('product:library.tags.count', { count: filter.tagIds.length })

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-64 max-md:w-full">
          <Input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder={t('product:library.search')}
            aria-label={t('product:library.search')}
            className="glass h-9 border-0 pl-10"
          />
          <Icons.Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2" />
        </div>

        <div
          role="group"
          aria-label={t('product:library.filter.type')}
          className="glass flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1"
        >
          <button
            type="button"
            aria-pressed={filter.types.length === 0}
            onClick={() => onFilter({ ...filter, types: [] })}
            className={cn(chip, filter.types.length === 0 && chipOn)}
          >
            {t('product:library.filter.all')}
          </button>
          {ASSET_TYPES.map(type => (
            <button
              key={type}
              type="button"
              aria-pressed={filter.types.includes(type)}
              onClick={() => onFilter({ ...filter, types: toggled(filter.types, type) })}
              className={cn(chip, filter.types.includes(type) && chipOn)}
            >
              {t(`product:library.filter.${type}`)}
            </button>
          ))}
        </div>

        <FilterMenu
          label={t('product:library.project.label')}
          value={project}
          icon={<Icons.Folder className="size-4" />}
        >
          <DropdownMenuRadioGroup
            value={filter.projectId ?? ANY}
            onValueChange={value => onFilter({ ...filter, projectId: value === ANY ? null : value })}
          >
            <DropdownMenuRadioItem value={ANY}>{t('product:library.project.any')}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value={NO_PROJECT}>{t('product:library.project.none')}</DropdownMenuRadioItem>
            {projects.map(item => (
              <DropdownMenuRadioItem key={item.id} value={item.id}>
                <span className="truncate">{item.name}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={props.onManage}>{t('product:library.manage.open')}</DropdownMenuItem>
        </FilterMenu>

        <FilterMenu label={t('product:library.tags.label')} value={tagSummary} icon={<Icons.Tag className="size-4" />}>
          {tags.length === 0 && (
            <p className="text-muted-foreground px-2 py-1.5 text-sm">{t('product:library.tags.empty')}</p>
          )}
          {tags.map(tag => (
            <DropdownMenuCheckboxItem
              key={tag.id}
              checked={filter.tagIds.includes(tag.id)}
              // 连续勾选多个标签时菜单保持打开。
              onSelect={event => event.preventDefault()}
              onCheckedChange={() => onFilter({ ...filter, tagIds: toggled(filter.tagIds, tag.id) })}
            >
              <span className="truncate">{tag.name}</span>
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={props.onManage}>{t('product:library.manage.open')}</DropdownMenuItem>
        </FilterMenu>

        <FilterMenu
          label={t('product:library.range.label')}
          value={filter.range ? t(`product:library.range.${filter.range}`) : null}
          icon={<Icons.Calendar className="size-4" />}
        >
          <DropdownMenuRadioGroup
            value={filter.range ?? ANY}
            onValueChange={value =>
              onFilter({ ...filter, range: SAVED_VIEW_RANGES.find(range => range === value) ?? null })
            }
          >
            <DropdownMenuRadioItem value={ANY}>{t('product:library.range.any')}</DropdownMenuRadioItem>
            {SAVED_VIEW_RANGES.map(range => (
              <DropdownMenuRadioItem key={range} value={range}>
                {t(`product:library.range.${range}`)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </FilterMenu>

        {!isEmptyFilter(filter) && (
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onFilter({ ...filter, types: [], projectId: null, tagIds: [], range: null, q: '' })}
            >
              {t('product:library.clear')}
            </Button>
            {!trashed && props.activeViewId === null && (
              <Button variant="outline" size="sm" onClick={props.onSaveView}>
                <Icons.Bookmark />
                {t('product:library.views.save')}
              </Button>
            )}
          </>
        )}

        <div className="flex-1" />

        <Button
          variant={trashed ? 'secondary' : 'ghost'}
          size="sm"
          aria-pressed={trashed}
          onClick={() => props.onTrashed(!trashed)}
        >
          <Icons.Trash />
          {t('product:library.trash.title')}
        </Button>
        <div role="group" aria-label={t('product:library.layout.label')} className="glass flex rounded-full p-1">
          {(['grid', 'list'] as const).map(value => (
            <button
              key={value}
              type="button"
              aria-pressed={layout === value}
              aria-label={t(`product:library.layout.${value}`)}
              onClick={() => props.onLayout(value)}
              className={cn(chip, 'w-8 justify-center px-0', layout === value && chipOn)}
            >
              {value === 'grid' ? <Icons.LayoutGrid className="size-4" /> : <Icons.List className="size-4" />}
            </button>
          ))}
        </div>
      </div>

      {views.length > 0 && !trashed && (
        <ul aria-label={t('product:library.views.label')} className="flex flex-wrap items-center gap-2">
          {views.map(view => (
            <li
              key={view.id}
              className={cn(
                'glass flex h-8 items-center rounded-full pr-1 pl-3 text-sm',
                props.activeViewId === view.id && 'text-foreground ring-primary ring-1'
              )}
            >
              <button
                type="button"
                aria-pressed={props.activeViewId === view.id}
                onClick={() => props.onOpenView(view)}
                className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex items-center gap-1.5 rounded-full font-medium outline-none focus-visible:ring-2 aria-pressed:text-foreground"
              >
                <Icons.Bookmark className="size-3.5" />
                <span className="max-w-40 truncate">{view.name}</span>
              </button>
              <Button
                variant="ghost"
                size="icon-xs"
                className="ml-1"
                aria-label={t('product:library.views.delete', { name: view.name })}
                onClick={() => props.onDeleteView(view)}
              >
                <Icons.X />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
