import type { FormEvent, ReactNode } from 'react'

import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { toast } from 'sonner'

import { useTranslation } from '@libs/i18n'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
  Button,
  Input,
  Skeleton
} from '@libs/ui-web'

import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardDescription,
  SettingsCardFooter,
  SettingsCardHeader,
  SettingsCardTitle
} from '../../common/components/layout/settings-card'
import { organization } from '../organization/lib/api'
import { Pane } from './pane'
import { useWorkspace } from './use-workspace'

/** Better Auth answers `{ error }` instead of throwing when a call is refused. */
export function refused(result: unknown): boolean {
  return Boolean(result && typeof result === 'object' && 'error' in result && (result as { error: unknown }).error)
}

function Confirm({
  trigger,
  title,
  body,
  action,
  onConfirm
}: {
  readonly trigger: ReactNode
  readonly title: string
  readonly body: string
  readonly action: string
  readonly onConfirm: () => void
}) {
  const { t } = useTranslation(['common'])
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('common:cancel')}</AlertDialogCancel>
          <AlertDialogAction data-testid="settings-confirm" onClick={onConfirm}>
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export { Confirm }

/** The workspace's name, and the two ways out of it: leaving, or (for its owner) deleting it. */
export function WorkspaceGeneralPane({ onGone = () => window.location.reload() }: { readonly onGone?: () => void }) {
  const { t } = useTranslation(['product'])
  const { workspace, isPending, refetch, canManage, isOwner } = useWorkspace()
  const [name, setName] = useState('')
  useEffect(() => setName(workspace?.name ?? ''), [workspace?.name])

  const fail = () => toast.error(t('product:settings.workspace.failed'))
  /** After leaving or deleting, the workspace is gone for this person: by default the app starts again and picks another. */
  const restart = onGone

  const rename = useMutation({
    ...organization.mutations.update,
    onSuccess: result => {
      if (refused(result)) return fail()
      toast.success(t('product:settings.workspace.saved'))
      void refetch()
    },
    onError: fail
  })
  const leave = useMutation({
    ...organization.mutations.leave,
    onSuccess: result => (refused(result) ? fail() : restart()),
    onError: fail
  })
  const remove = useMutation({
    ...organization.mutations.delete,
    onSuccess: result => (refused(result) ? fail() : restart()),
    onError: fail
  })

  const title = t('product:settings.panes.workspace.title')
  const description = t('product:settings.panes.workspace.description')

  if (isPending && !workspace) {
    return (
      <Pane title={title} description={description}>
        <Skeleton className="h-40" />
      </Pane>
    )
  }
  if (!workspace) {
    return (
      <Pane title={title} description={description}>
        <p className="text-muted-foreground text-sm">{t('product:settings.workspace.none')}</p>
      </Pane>
    )
  }

  const trimmed = name.trim()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!trimmed || trimmed === workspace.name) return
    rename.mutate({ organizationId: workspace.id, data: { name: trimmed } })
  }

  return (
    <Pane title={title} description={description}>
      <SettingsCard>
        <SettingsCardHeader>
          <SettingsCardTitle>{t('product:settings.workspace.name')}</SettingsCardTitle>
          <SettingsCardDescription>
            {canManage ? t('product:settings.workspace.nameDescription') : t('product:settings.workspace.adminOnly')}
          </SettingsCardDescription>
        </SettingsCardHeader>
        <SettingsCardContent className={canManage ? undefined : 'pb-6'}>
          <form id="settings-workspace-name-form" onSubmit={submit}>
            <Input
              data-testid="settings-workspace-name"
              aria-label={t('product:settings.workspace.name')}
              value={name}
              maxLength={64}
              disabled={!canManage}
              onChange={event => setName(event.target.value)}
              className="max-w-sm"
            />
          </form>
        </SettingsCardContent>
        {canManage ? (
          <SettingsCardFooter className="justify-end">
            <Button
              type="submit"
              form="settings-workspace-name-form"
              size="sm"
              data-testid="settings-workspace-save"
              disabled={!trimmed || trimmed === workspace.name || rename.isPending}
            >
              {t('product:settings.workspace.save')}
            </Button>
          </SettingsCardFooter>
        ) : null}
      </SettingsCard>

      {isOwner ? (
        <SettingsCard variant="destructive">
          <SettingsCardHeader>
            <SettingsCardTitle>{t('product:settings.workspace.delete')}</SettingsCardTitle>
            <SettingsCardDescription>{t('product:settings.workspace.deleteDescription')}</SettingsCardDescription>
          </SettingsCardHeader>
          <SettingsCardFooter>
            <Confirm
              trigger={
                <Button variant="destructive" size="sm" data-testid="settings-workspace-delete">
                  {t('product:settings.workspace.delete')}
                </Button>
              }
              title={t('product:settings.workspace.delete')}
              body={t('product:settings.workspace.deleteConfirm', { name: workspace.name })}
              action={t('product:settings.workspace.delete')}
              onConfirm={() => remove.mutate({ organizationId: workspace.id })}
            />
          </SettingsCardFooter>
        </SettingsCard>
      ) : (
        <SettingsCard variant="destructive">
          <SettingsCardHeader>
            <SettingsCardTitle>{t('product:settings.workspace.leave')}</SettingsCardTitle>
            <SettingsCardDescription>{t('product:settings.workspace.leaveDescription')}</SettingsCardDescription>
          </SettingsCardHeader>
          <SettingsCardFooter>
            <Confirm
              trigger={
                <Button variant="destructive" size="sm" data-testid="settings-workspace-leave">
                  {t('product:settings.workspace.leave')}
                </Button>
              }
              title={t('product:settings.workspace.leave')}
              body={t('product:settings.workspace.leaveConfirm', { name: workspace.name })}
              action={t('product:settings.workspace.leave')}
              onConfirm={() => leave.mutate({ organizationId: workspace.id })}
            />
          </SettingsCardFooter>
        </SettingsCard>
      )}
    </Pane>
  )
}
