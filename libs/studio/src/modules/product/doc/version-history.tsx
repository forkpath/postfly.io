'use client'

import type { CollabSession, VersionOutcome } from './collab-session'
import type { DocSnapshot } from '@libs/asset-contract'

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'

import { docKeys, docQueries, useApiClient } from '@libs/api-client'
import { DOC_SNAPSHOT_LABEL_MAX_LENGTH } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { Button, Icons, Input, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@libs/ui-web'

import { useWorkspaceId } from '../product-shell'

type VersionFailure = Extract<VersionOutcome, { ok: false }>['error']

export interface VersionHistoryProps {
  docId: string
  session: CollabSession | null
  /** Editors and the owner save and restore; viewers only look. */
  canEdit: boolean
  /** Saving and restoring act on the live document, so both need the connection. */
  online: boolean
  open: boolean
  onOpenChange(open: boolean): void
}

/**
 * The saved versions of a document. A version is saved by name, on a timer while people edit, or
 * right before a restore, so putting an earlier version back never loses what was there.
 */
export function VersionHistory({ docId, session, canEdit, online, open, onOpenChange }: VersionHistoryProps) {
  const { t, i18n } = useTranslation(['product'])
  const api = useApiClient()
  const client = useQueryClient()
  const organizationId = useWorkspaceId()
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState<'save' | 'restore' | null>(null)
  const [failure, setFailure] = useState<VersionFailure | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)

  const versions = useQuery({ ...docQueries.versions(api, { organizationId, id: docId }), enabled: open })
  // Anyone saving or restoring changes the list, so it is read again whoever did it.
  useEffect(() => {
    if (!session) return
    return session.onVersionChange(() => {
      void client.invalidateQueries({ queryKey: docKeys.versions(organizationId, docId) })
    })
  }, [session, client, organizationId, docId])

  const when = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' })
  const usable = canEdit && online && session !== null && busy === null

  const run = async (kind: 'save' | 'restore', ask: Parameters<CollabSession['requestVersion']>[0]) => {
    if (!session) return
    setBusy(kind)
    setFailure(null)
    const outcome = await session.requestVersion(ask)
    setBusy(null)
    setConfirming(null)
    if (!outcome.ok) {
      setFailure(outcome.error)
      return
    }
    if (kind === 'save') setLabel('')
    void client.invalidateQueries({ queryKey: docKeys.versions(organizationId, docId) })
  }
  const save = () => {
    const name = label.trim()
    void run('save', name ? { type: 'version.save', label: name } : { type: 'version.save' })
  }

  const items = versions.data?.items ?? []

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-4 p-5 sm:max-w-sm" data-testid="doc-history">
        <SheetHeader className="p-0">
          <SheetTitle>{t('product:doc.history.title')}</SheetTitle>
          <SheetDescription>{t('product:doc.history.description')}</SheetDescription>
        </SheetHeader>

        {canEdit ? (
          <form
            className="flex items-center gap-2"
            onSubmit={event => {
              event.preventDefault()
              if (usable) save()
            }}
          >
            <Input
              value={label}
              maxLength={DOC_SNAPSHOT_LABEL_MAX_LENGTH}
              disabled={!usable}
              aria-label={t('product:doc.history.name')}
              placeholder={t('product:doc.history.namePlaceholder')}
              data-testid="doc-history-name"
              onChange={event => setLabel(event.target.value)}
            />
            <Button type="submit" size="sm" disabled={!usable} data-testid="doc-history-save">
              {busy === 'save' ? t('product:doc.history.saving') : t('product:doc.history.save')}
            </Button>
          </form>
        ) : (
          <p className="text-muted-foreground text-xs">{t('product:doc.history.viewOnly')}</p>
        )}
        {canEdit && !online ? (
          <p className="text-muted-foreground text-xs" role="status">
            {t('product:doc.history.offline')}
          </p>
        ) : null}
        {failure ? (
          <p className="text-destructive text-sm" role="alert" data-testid="doc-history-error">
            {t(`product:doc.history.error.${failure}`)}
          </p>
        ) : null}

        {versions.isError ? (
          <p className="text-destructive text-sm" role="alert">
            {t('product:doc.history.loadFailed')}
          </p>
        ) : versions.isPending ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm" role="status">
            <Icons.Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
            {t('product:doc.loading')}
          </p>
        ) : items.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('product:doc.history.empty')}</p>
        ) : (
          <ol className="-mx-1 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1" data-testid="doc-history-list">
            {items.map(version => (
              <VersionRow
                key={version.id}
                version={version}
                when={when.format(new Date(version.createdAt))}
                canRestore={usable}
                showRestore={canEdit}
                confirming={confirming === version.id}
                restoring={busy === 'restore' && confirming === version.id}
                onAsk={() => setConfirming(version.id)}
                onCancel={() => setConfirming(null)}
                onRestore={() => void run('restore', { type: 'version.restore', snapshotId: version.id })}
              />
            ))}
          </ol>
        )}
      </SheetContent>
    </Sheet>
  )
}

function VersionRow({
  version,
  when,
  canRestore,
  showRestore,
  confirming,
  restoring,
  onAsk,
  onCancel,
  onRestore
}: {
  version: DocSnapshot
  when: string
  canRestore: boolean
  showRestore: boolean
  confirming: boolean
  restoring: boolean
  onAsk(): void
  onCancel(): void
  onRestore(): void
}) {
  const { t } = useTranslation(['product'])
  const name = version.label ?? t(`product:doc.history.kind.${version.kind}`)
  return (
    <li
      className="border-border border flex flex-col gap-2 rounded-md p-3"
      data-testid="doc-version"
      data-kind={version.kind}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-foreground truncate text-sm font-medium" title={name}>
            {name}
          </p>
          <p className="text-muted-foreground text-xs">
            {when}
            {version.author ? ` · ${version.author.name}` : ''}
          </p>
          <p className="text-muted-foreground text-xs tabular-nums">
            {t('product:doc.words', { count: version.wordCount })}
          </p>
        </div>
        {showRestore && !confirming ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={!canRestore}
            aria-label={t('product:doc.history.restoreOf', { name, when })}
            data-testid="doc-version-restore"
            onClick={onAsk}
          >
            <Icons.Undo2 className="size-4" />
            {t('product:doc.history.restore')}
          </Button>
        ) : null}
      </div>
      {confirming ? (
        <div className="flex flex-col gap-2" role="group" aria-label={t('product:doc.history.confirm')}>
          <p className="text-muted-foreground text-xs text-pretty">{t('product:doc.history.confirmHint')}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" disabled={restoring} onClick={onCancel}>
              {t('product:doc.history.cancel')}
            </Button>
            <Button size="sm" disabled={restoring} data-testid="doc-version-confirm" onClick={onRestore}>
              {restoring ? t('product:doc.history.restoring') : t('product:doc.history.confirm')}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  )
}
