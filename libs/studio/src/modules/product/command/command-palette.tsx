import type { ProductSection } from '../nav'

import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { contentKeys, contentRequests, useApiClient } from '@libs/api-client'
import { useTranslation } from '@libs/i18n'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Icons
} from '@libs/ui-web'

import { pathsConfig } from '../../../config/paths'
import { TYPE_ICON } from '../library/asset-card'
import { useLibraryIntent } from '../library/library-intent'
import { useLibraryReferences } from '../library/use-library'
import { PRODUCT_NAV } from '../nav'
import { useWorkspaceId } from '../product-shell'

/** 面板里最多列出的资产数；想看全部结果用「在 Library 中搜索」。 */
export const PALETTE_ASSET_LIMIT = 8
const PALETTE_REFERENCE_LIMIT = 5
const DEBOUNCE_MS = 200

function useDebounced(value: string, delayMs: number): string {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, delayMs])
  return settled
}

export interface CommandPaletteProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}

/**
 * ⌘K 面板：搜资产（服务端搜索，匹配标题、文件名、项目名、标签名），按名字找项目和标签，
 * 或跳到一级页面。选中资产会在 Library 里打开它的详情；选中项目、标签会把 Library 换成对应的筛选。
 */
export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const { t } = useTranslation(['product'])
  const navigate = useNavigate()
  const api = useApiClient()
  const organizationId = useWorkspaceId()
  const references = useLibraryReferences()
  const { send } = useLibraryIntent()
  const [query, setQuery] = useState('')
  const term = useDebounced(query.trim(), DEBOUNCE_MS)

  // 每次打开都从空白开始。
  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  const assets = useQuery({
    queryKey: [...contentKeys.assets(organizationId), 'palette', term],
    queryFn: () => contentRequests.listAssets(api, { organizationId, q: term, limit: PALETTE_ASSET_LIMIT }),
    enabled: open && term.length > 0,
    placeholderData: keepPreviousData
  })

  const typed = query.trim()
  const needle = typed.toLowerCase()
  const byName = <TItem extends { name: string }>(items: TItem[]) =>
    needle ? items.filter(item => item.name.toLowerCase().includes(needle)).slice(0, PALETTE_REFERENCE_LIMIT) : []
  const projects = byName(references.projects)
  const tags = byName(references.tags)
  const sections = PRODUCT_NAV.map(item => ({ ...item, label: t(`product:nav.${item.section}`) })).filter(
    item => !needle || item.label.toLowerCase().includes(needle)
  )
  const found = typed && term === typed ? (assets.data?.items ?? []) : []
  const searching = typed.length > 0 && (term !== typed || assets.isFetching)
  const projectName = (id: string | null) => references.projects.find(project => project.id === id)?.name

  const go = (href: string) => {
    onOpenChange(false)
    void navigate({ to: href as never })
  }
  const toLibrary = (intent: Parameters<typeof send>[0]) => {
    send(intent)
    go(pathsConfig.app.library)
  }
  const goSection = (section: ProductSection) => go(pathsConfig.app[section])

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('product:command.title')}
      description={t('product:command.description')}
      className="top-[20%] translate-y-0 sm:max-w-xl"
    >
      <Command shouldFilter={false} label={t('product:command.title')}>
        <CommandInput value={query} onValueChange={setQuery} placeholder={t('product:command.placeholder')} />
        <CommandList className="max-h-[60vh]">
          {typed && !searching && <CommandEmpty>{t('product:command.empty')}</CommandEmpty>}
          {typed && (
            <CommandGroup heading={t('product:command.assets')}>
              {found.map(asset => {
                const TypeIcon = TYPE_ICON[asset.type]
                return (
                  <CommandItem
                    key={asset.id}
                    value={`asset:${asset.id}`}
                    onSelect={() => toLibrary({ kind: 'asset', assetId: asset.id })}
                  >
                    <TypeIcon />
                    <span className="truncate">{asset.title}</span>
                    {asset.projectId && (
                      <span className="text-muted-foreground ml-auto shrink-0 text-xs">
                        {projectName(asset.projectId)}
                      </span>
                    )}
                  </CommandItem>
                )
              })}
              {searching && found.length === 0 && (
                <div className="text-muted-foreground px-2 py-1.5 text-sm" role="status">
                  {t('product:command.searching')}
                </div>
              )}
              <CommandItem value="library-search" onSelect={() => toLibrary({ kind: 'filter', filter: { q: typed } })}>
                <Icons.Search />
                <span className="truncate">{t('product:command.searchLibrary', { query: typed })}</span>
              </CommandItem>
            </CommandGroup>
          )}
          {projects.length > 0 && (
            <CommandGroup heading={t('product:command.projects')}>
              {projects.map(project => (
                <CommandItem
                  key={project.id}
                  value={`project:${project.id}`}
                  onSelect={() => toLibrary({ kind: 'filter', filter: { projectId: project.id } })}
                >
                  <Icons.Folder />
                  <span className="truncate">{project.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {tags.length > 0 && (
            <CommandGroup heading={t('product:command.tags')}>
              {tags.map(tag => (
                <CommandItem
                  key={tag.id}
                  value={`tag:${tag.id}`}
                  onSelect={() => toLibrary({ kind: 'filter', filter: { tagIds: [tag.id] } })}
                >
                  <Icons.Tag />
                  <span className="truncate">{tag.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {sections.length > 0 && (
            <CommandGroup heading={t('product:command.goTo')}>
              {sections.map(item => (
                <CommandItem
                  key={item.section}
                  value={`section:${item.section}`}
                  onSelect={() => goSection(item.section)}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
