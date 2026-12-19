import type { FormEvent } from 'react'
import type { Asset, ListTagsRes, Project, Tag } from '@libs/asset-contract'
import type { Filing } from '~/lib/capture/target'

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { contentKeys, contentMutations, contentQueries } from '@libs/api-client'
import { TAG_NAME_MAX_LENGTH } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Button, Icons, Input, Skeleton } from '@libs/ui-web'

import { apiClient } from '~/lib/api'
import { createIndexedDbQueue } from '~/lib/capture/queue'
import { filingOf, pruneFiling, TARGET_MAX_TAGS, toggleTag } from '~/lib/capture/target'
import { currentOrganizationId } from '~/lib/capture/workspace'
import { StorageKey, useStorage } from '~/lib/storage'

/** As many as the popup lists; the newest of the same list the web Home shows. */
export const POPUP_RECENT_LIMIT = 10
/** While the popup is open the list follows the library: a capture appears, its thumbnail gets drawn. */
export const POPUP_POLL_MS = 4_000

/** Where a recent item opens on the web: a document in the editor, anything else in the Library. */
export function assetHref(webUrl: string, asset: Pick<Asset, 'id' | 'type'>): string {
  return asset.type === 'doc' ? `${webUrl}/studio/${asset.id}` : `${webUrl}/library?asset=${asset.id}`
}

export interface PopupLibraryContentProps {
  /** Web 端的站点地址，条目在那里打开。 */
  readonly webUrl: string
  /** null：还没加载出来。 */
  readonly projects: readonly Project[] | null
  readonly tags: readonly Tag[] | null
  readonly referencesFailed?: boolean
  readonly filing: Filing
  readonly recent: readonly Asset[] | null
  readonly recentFailed?: boolean
  /** 还在本机等待发送的条数。 */
  readonly waiting?: number
  readonly creatingTag?: boolean
  readonly tagFailed?: boolean
  readonly onProject?: (projectId: string | null) => void
  readonly onToggleTag?: (tagId: string) => void
  readonly onCreateTag?: (name: string) => void
}

const NO_PROJECT = ''

/**
 * 登录后的弹窗：上面选「保存到」哪个项目、带哪些标签（选择会记住，之后右键保存的内容都按它归档），
 * 下面是库里最近的 10 条，与 Web 的 Home 同一份数据。
 */
export const PopupLibraryContent = ({
  webUrl,
  projects,
  tags,
  referencesFailed = false,
  filing,
  recent,
  recentFailed = false,
  waiting = 0,
  creatingTag = false,
  tagFailed = false,
  onProject,
  onToggleTag,
  onCreateTag
}: PopupLibraryContentProps) => {
  const { t, i18n } = useTranslation('product')
  const [name, setName] = useState('')
  const when = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    [i18n.language]
  )

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return
    onCreateTag?.(trimmed)
    setName('')
  }
  const full = filing.tagIds.length >= TARGET_MAX_TAGS

  return (
    <main className="flex w-full flex-col gap-4" data-testid="popup-signed-in">
      <section className="flex flex-col gap-2.5" aria-labelledby="popup-target-title" data-testid="popup-target">
        <h1 id="popup-target-title" className="text-base font-medium">
          {t('extension.target.title')}
        </h1>
        {referencesFailed ? (
          <p role="alert" className="text-destructive text-sm" data-testid="popup-target-problem">
            {t('extension.target.problem')}
          </p>
        ) : projects === null || tags === null ? (
          <Skeleton className="h-20 w-full rounded-2xl" data-testid="popup-target-loading" />
        ) : (
          <>
            <label className="flex items-center gap-3 text-sm">
              <span className="text-muted-foreground w-14 shrink-0">{t('extension.target.project')}</span>
              <select
                className="border-input bg-background focus-visible:ring-ring h-9 min-w-0 flex-1 rounded-md border px-2 text-sm outline-none focus-visible:ring-2"
                value={filing.projectId ?? NO_PROJECT}
                onChange={event => onProject?.(event.target.value === NO_PROJECT ? null : event.target.value)}
                data-testid="popup-project"
              >
                <option value={NO_PROJECT}>{t('extension.target.noProject')}</option>
                {projects.map(project => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-start gap-3 text-sm">
              <span className="text-muted-foreground w-14 shrink-0 pt-1">{t('extension.target.tags')}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {tags.length === 0 ? (
                  <p className="text-muted-foreground pt-1 text-sm">{t('extension.target.noTags')}</p>
                ) : (
                  <ul className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto" data-testid="popup-tags">
                    {tags.map(tag => {
                      const on = filing.tagIds.includes(tag.id)
                      return (
                        <li key={tag.id}>
                          <button
                            type="button"
                            aria-pressed={on}
                            disabled={!on && full}
                            onClick={() => onToggleTag?.(tag.id)}
                            className={cn(
                              'border-border focus-visible:ring-ring max-w-40 truncate rounded-full border px-2.5 py-0.5 text-xs outline-none focus-visible:ring-2 disabled:opacity-50',
                              on && 'bg-primary text-primary-foreground border-transparent'
                            )}
                          >
                            {tag.name}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
                <form className="flex gap-2" onSubmit={submit}>
                  <Input
                    value={name}
                    onChange={event => setName(event.target.value)}
                    maxLength={TAG_NAME_MAX_LENGTH}
                    placeholder={t('extension.target.newTag')}
                    aria-label={t('extension.target.newTag')}
                    className="h-8 text-sm"
                    data-testid="popup-new-tag"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="outline"
                    disabled={creatingTag || full || name.trim() === ''}
                    data-testid="popup-add-tag"
                  >
                    {t('extension.target.addTag')}
                  </Button>
                </form>
                {tagFailed && (
                  <p role="alert" className="text-destructive text-xs" data-testid="popup-tag-problem">
                    {t('extension.target.tagProblem')}
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      <section className="flex flex-col gap-2.5" aria-labelledby="popup-recent-title">
        <div className="flex items-center justify-between gap-2">
          <h2 id="popup-recent-title" className="text-base font-medium">
            {t('extension.recent.title')}
          </h2>
          <a
            href={`${webUrl}/library`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary text-sm underline-offset-4 hover:underline"
            data-testid="popup-open-library"
          >
            {t('extension.openLibrary')}
          </a>
        </div>
        {waiting > 0 && (
          <p className="text-muted-foreground text-xs" data-testid="popup-waiting">
            {t('extension.recent.waiting', { count: waiting })}
          </p>
        )}
        {recentFailed ? (
          <p role="alert" className="text-destructive text-sm" data-testid="popup-recent-problem">
            {t('extension.recent.problem')}
          </p>
        ) : recent === null ? (
          <Skeleton className="h-28 w-full rounded-2xl" data-testid="popup-recent-loading" />
        ) : recent.length === 0 ? (
          <div
            className="border-border flex flex-col items-center gap-2 rounded-2xl border border-dashed px-4 py-8 text-center"
            data-testid="popup-recent-empty"
          >
            <Icons.LayoutGrid className="text-muted-foreground size-6" />
            <p className="text-sm font-medium">{t('extension.recent.emptyTitle')}</p>
            <p className="text-muted-foreground text-sm text-pretty">{t('extension.recent.emptyDescription')}</p>
          </div>
        ) : (
          <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto" data-testid="popup-recent">
            {recent.map(asset => (
              <li key={asset.id} data-status={asset.status}>
                <a
                  href={assetHref(webUrl, asset)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('extension.recent.open', { title: asset.title })}
                  className="hover:bg-accent focus-visible:ring-ring flex items-center gap-3 rounded-xl p-1.5 outline-none focus-visible:ring-2"
                >
                  <span className="bg-muted flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg">
                    {asset.thumbnailUrl ? (
                      <img src={asset.thumbnailUrl} alt="" className="size-full object-cover" />
                    ) : (
                      <Icons.LayoutGrid className="text-muted-foreground size-4" />
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium">{asset.title}</span>
                    <span className="text-muted-foreground truncate text-xs">
                      {t(`library.type.${asset.type}`)} ·{' '}
                      {asset.status === 'processing'
                        ? t('extension.recent.processing')
                        : asset.status === 'failed'
                          ? t('extension.recent.failed')
                          : when.format(new Date(asset.createdAt))}
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}

/** 弹窗登录后的内容：自己取数据，把选择写进插件存储，background 发送收集内容时读它。 */
export const PopupLibrary = ({ webUrl }: { readonly webUrl: string }) => {
  const queryClient = useQueryClient()
  const token = useStorage(StorageKey.AUTH_TOKEN)
  const target = useStorage(StorageKey.CAPTURE_TARGET)

  const organization = useQuery({
    queryKey: ['extension', 'organization', token.data],
    queryFn: currentOrganizationId,
    enabled: token.ready && !!token.data,
    retry: false
  })
  const organizationId = organization.data ?? ''
  const enabled = organizationId !== ''

  const projects = useQuery({ ...contentQueries.projects(apiClient, { organizationId }), enabled })
  const tags = useQuery({ ...contentQueries.tags(apiClient, { organizationId }), enabled })
  const recent = useQuery({
    ...contentQueries.assets(apiClient, { organizationId, limit: POPUP_RECENT_LIMIT }),
    enabled,
    refetchInterval: POPUP_POLL_MS
  })
  const waiting = useQuery({
    queryKey: ['extension', 'waiting'],
    queryFn: async () => (await createIndexedDbQueue().list()).length,
    refetchInterval: POPUP_POLL_MS
  })

  const stored = useMemo(
    () => filingOf(target.ready ? target.data : null, organizationId),
    [target.ready, target.data, organizationId]
  )
  // What was chosen may have been deleted on the web since: show, and keep, only what still exists.
  const filing = useMemo(() => {
    if (!projects.data || !tags.data) return stored
    return pruneFiling(
      stored,
      new Set(projects.data.items.map(project => project.id)),
      new Set(tags.data.items.map(tag => tag.id))
    )
  }, [stored, projects.data, tags.data])

  const { set } = target
  const choose = (next: Filing) => {
    if (enabled) set({ organizationId, projectId: next.projectId, tagIds: [...next.tagIds] })
  }
  const stale = enabled && target.ready && filing !== stored
  useEffect(() => {
    if (stale) set({ organizationId, projectId: filing.projectId, tagIds: [...filing.tagIds] })
  }, [stale, set, organizationId, filing])

  const createTag = useMutation({
    mutationFn: async (name: string) => {
      const existing = tags.data?.items.find(tag => tag.name.toLowerCase() === name.toLowerCase())
      return existing ?? contentMutations.createTag.fn(apiClient, { name }, { organizationId })
    },
    onSuccess: async tag => {
      // The list must know the tag before it is chosen: a choice the list does not hold is dropped as deleted.
      queryClient.setQueryData<ListTagsRes>(contentKeys.tags(organizationId), known =>
        known && !known.items.some(item => item.id === tag.id) ? { ...known, items: [...known.items, tag] } : known
      )
      if (!filing.tagIds.includes(tag.id)) choose({ ...filing, tagIds: toggleTag(filing.tagIds, tag.id) })
      await queryClient.invalidateQueries({ queryKey: contentKeys.tags(organizationId) })
    },
    // The problem is shown next to the field.
    onError: () => undefined
  })

  return (
    <PopupLibraryContent
      webUrl={webUrl}
      projects={projects.data?.items ?? null}
      tags={tags.data?.items ?? null}
      referencesFailed={organization.isError || projects.isError || tags.isError}
      filing={filing}
      recent={recent.data?.items ?? null}
      recentFailed={organization.isError || recent.isError}
      waiting={waiting.data ?? 0}
      creatingTag={createTag.isPending}
      tagFailed={createTag.isError}
      onProject={projectId => choose({ ...filing, projectId })}
      onToggleTag={tagId => choose({ ...filing, tagIds: toggleTag(filing.tagIds, tagId) })}
      onCreateTag={name => createTag.mutate(name)}
    />
  )
}
