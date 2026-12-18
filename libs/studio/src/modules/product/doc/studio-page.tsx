'use client'

import type { Asset } from '@libs/asset-contract'

import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'

import { contentKeys, contentQueries, docMutations, useApiClient } from '@libs/api-client'
import {
  DOC_IMPORT_ACCEPT,
  DOC_IMPORT_MAX_LENGTH,
  DOC_MIME,
  docImportFormatOf,
  docImportTitleOf
} from '@libs/asset-contract'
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

export type DocImportProblem = 'unsupported' | 'tooLarge' | 'failed'

/**
 * Turns a Markdown, text or HTML file into a document and opens it. The file is read here and its
 * text sent once; a file of another kind or over the limit is refused before anything is sent.
 */
export function useImportDoc() {
  const api = useApiClient()
  const client = useQueryClient()
  const organizationId = useWorkspaceId()
  const navigate = useNavigate()
  const [problem, setProblem] = useState<DocImportProblem | null>(null)
  const mutation = useMutation(
    docMutations.import.options(
      api,
      { organizationId },
      {
        onSuccess: doc => {
          void client.invalidateQueries({ queryKey: contentKeys.assets(organizationId) })
          void navigate({ to: pathsConfig.doc(doc.id) as never })
        },
        onError: () => setProblem('failed')
      }
    )
  )
  const importFile = async (file: File) => {
    setProblem(null)
    const format = docImportFormatOf(file.name)
    if (!format) return setProblem('unsupported')
    // A file this large holds more text than the limit however it is encoded: not worth reading.
    if (file.size > DOC_IMPORT_MAX_LENGTH * 4) return setProblem('tooLarge')
    let content: string
    try {
      content = await file.text()
    } catch {
      return setProblem('failed')
    }
    if (content.length > DOC_IMPORT_MAX_LENGTH) return setProblem('tooLarge')
    mutation.mutate({ format, content, title: docImportTitleOf(file.name) })
  }
  return { importFile, problem, isPending: mutation.isPending }
}

/** Studio: the documents of the workspace, newest edit first, and the way to start a new one. */
export function StudioPage() {
  const { t, i18n } = useTranslation(['product'])
  const api = useApiClient()
  const organizationId = useWorkspaceId()
  const docs = useQuery(contentQueries.assets(api, { organizationId, types: ['doc'], limit: STUDIO_DOC_LIMIT }))
  const create = useCreateDoc()
  const importer = useImportDoc()
  const picker = useRef<HTMLInputElement>(null)
  // Uploaded Markdown and text files are documents too, but only Postfly documents open in the editor.
  const items = (docs.data?.items ?? []).filter(asset => asset.mime === DOC_MIME)
  const when = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })

  const newButton = (
    <div className="flex items-center gap-2">
      <input
        ref={picker}
        type="file"
        accept={DOC_IMPORT_ACCEPT}
        className="hidden"
        data-testid="studio-import-file"
        onChange={event => {
          const file = event.target.files?.[0]
          // Cleared so picking the same file again is noticed.
          event.target.value = ''
          if (file) void importer.importFile(file)
        }}
      />
      <Button
        variant="ghost"
        size="sm"
        className="rounded-full"
        disabled={importer.isPending}
        title={t('product:studio.importHint')}
        onClick={() => picker.current?.click()}
        data-testid="studio-import"
      >
        <Icons.Upload className="size-4" />
        {importer.isPending ? t('product:studio.importing') : t('product:studio.import')}
      </Button>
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
    </div>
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
      {importer.problem ? (
        <p className="text-destructive mb-3 px-1 text-sm" role="alert" data-testid="studio-import-problem">
          {t(
            importer.problem === 'unsupported'
              ? 'product:studio.importUnsupported'
              : importer.problem === 'tooLarge'
                ? 'product:studio.importTooLarge'
                : 'product:studio.importFailed'
          )}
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
