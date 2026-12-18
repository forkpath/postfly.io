'use client'

import type { Asset } from '@libs/asset-contract'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { contentKeys, contentQueries, docMutations, useApiClient } from '@libs/api-client'
import { DOC_MIME } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { Button, Icons } from '@libs/ui-web'

import { GoLink } from '../../../common/components/go-link'
import { pathsConfig } from '../../../config/paths'
import { ProductPage, useWorkspaceId } from '../product-shell'

/** How many documents Studio lists; older ones are found through the Library. */
export const STUDIO_DOC_LIMIT = 100

/** Creates an empty document and opens it. Shared by Studio and the New menu. */
export function useCreateDoc() {
  const api = useApiClient()
  const client = useQueryClient()
  const organizationId = useWorkspaceId()
  const navigate = useNavigate()
  return useMutation(
    docMutations.create.options(
      api,
      { organizationId },
      {
        onSuccess: doc => {
          void client.invalidateQueries({ queryKey: contentKeys.assets(organizationId) })
          void navigate({ to: pathsConfig.doc(doc.id) as never })
        }
      }
    )
  )
}

/** Studio: the documents of the workspace, newest edit first, and the way to start a new one. */
export function StudioPage() {
  const { t, i18n } = useTranslation(['product'])
  const api = useApiClient()
  const organizationId = useWorkspaceId()
  const docs = useQuery(contentQueries.assets(api, { organizationId, types: ['doc'], limit: STUDIO_DOC_LIMIT }))
  const create = useCreateDoc()
  // Uploaded Markdown and text files are documents too, but only Postfly documents open in the editor.
  const items = (docs.data?.items ?? []).filter(asset => asset.mime === DOC_MIME)
  const when = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })

  const newButton = (
    <Button
      variant="outline"
      size="sm"
      className="rounded-full"
      disabled={create.isPending}
      onClick={() => create.mutate({})}
      data-testid="studio-new-doc"
    >
      <Icons.Plus className="size-4" />
      {t('product:studio.new')}
    </Button>
  )

  return (
    <ProductPage
      title={t('product:nav.studio')}
      subtitle={docs.isSuccess && items.length > 0 ? t('product:studio.subtitle', { count: items.length }) : undefined}
      actions={newButton}
    >
      {create.isError ? (
        <p className="text-destructive mb-3 px-1 text-sm" role="alert">
          {t('product:studio.createFailed')}
        </p>
      ) : null}
      {docs.isError ? (
        <section className="glass flex h-full min-h-80 flex-col items-center justify-center gap-4 rounded-[20px] p-8">
          <p className="text-muted-foreground text-sm" role="alert">
            {t('product:studio.loadFailed')}
          </p>
          <Button variant="outline" size="sm" onClick={() => void docs.refetch()}>
            {t('product:studio.retry')}
          </Button>
        </section>
      ) : docs.isSuccess && items.length === 0 ? (
        <section className="glass flex h-full min-h-80 flex-col items-center justify-center gap-4 rounded-[20px] p-8 text-center">
          <span className="glass-thin text-primary flex size-14 items-center justify-center rounded-[20px]">
            <Icons.PenLine className="size-6" />
          </span>
          <h2 className="text-foreground text-xl font-semibold text-balance">{t('product:studio.empty.title')}</h2>
          <p className="text-muted-foreground max-w-md text-sm text-pretty">{t('product:studio.empty.description')}</p>
          <Button className="rounded-full" disabled={create.isPending} onClick={() => create.mutate({})}>
            {t('product:studio.new')}
          </Button>
        </section>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="studio-docs">
          {items.map(asset => (
            <DocCard key={asset.id} asset={asset} when={when} />
          ))}
        </ul>
      )}
    </ProductPage>
  )
}

function DocCard({ asset, when }: { asset: Asset; when: Intl.DateTimeFormat }) {
  const { t } = useTranslation(['product'])
  return (
    <li>
      <GoLink
        href={pathsConfig.doc(asset.id)}
        aria-label={t('product:studio.open', { title: asset.title })}
        className="glass hover:bg-glass-strong focus-visible:ring-ring flex items-center gap-3 rounded-[20px] p-4 outline-none transition-colors duration-150 focus-visible:ring-2"
      >
        <span className="glass-thin text-primary flex size-10 shrink-0 items-center justify-center rounded-[14px]">
          <Icons.FileText className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-foreground block truncate text-sm font-medium">{asset.title}</span>
          <span className="text-muted-foreground block truncate text-xs">
            {t('product:studio.updated', { when: when.format(new Date(asset.updatedAt)) })}
          </span>
        </span>
        <Icons.ChevronRight className="text-muted-foreground size-4" />
      </GoLink>
    </li>
  )
}
