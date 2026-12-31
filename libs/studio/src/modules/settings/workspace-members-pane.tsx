import type { FormEvent } from 'react'
import type { WorkspaceRole } from './use-workspace'

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { toast } from 'sonner'

import { useTranslation } from '@libs/i18n'
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Badge,
  Button,
  Icons,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton
} from '@libs/ui-web'

import {
  SettingsCard,
  SettingsCardContent,
  SettingsCardDescription,
  SettingsCardHeader,
  SettingsCardTitle
} from '../../common/components/layout/settings-card'
import { organization } from '../organization/lib/api'
import { Pane } from './pane'
import { strongestRole, useWorkspace } from './use-workspace'
import { Confirm, refused } from './workspace-general-pane'

const INVITE_ROLES = ['member', 'admin'] as const
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Who is in the workspace, who has been invited, and (for owners and admins) inviting and removing people. */
export function WorkspaceMembersPane() {
  const { t } = useTranslation(['product'])
  const { workspace, isPending, refetch, me, canManage } = useWorkspace()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<(typeof INVITE_ROLES)[number]>('member')

  const fail = () => toast.error(t('product:settings.members.failed'))
  const done = (message: string) => (result: unknown) => {
    if (refused(result)) return fail()
    toast.success(message)
    void refetch()
  }

  const invite = useMutation({
    ...organization.mutations.members.invite,
    onSuccess: result => {
      done(t('product:settings.members.sent'))(result)
      if (!refused(result)) setEmail('')
    },
    onError: fail
  })
  const remove = useMutation({
    ...organization.mutations.members.remove,
    onSuccess: done(t('product:settings.members.removed')),
    onError: fail
  })
  const cancel = useMutation({
    ...organization.mutations.invitations.cancel,
    onSuccess: done(t('product:settings.members.cancelled')),
    onError: fail
  })

  const title = t('product:settings.panes.members.title')
  const description = t('product:settings.panes.members.description')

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

  const pending = workspace.invitations.filter(invitation => invitation.status === 'pending')
  const address = email.trim().toLowerCase()
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!EMAIL.test(address)) return
    invite.mutate({ organizationId: workspace.id, email: address, role })
  }
  const roleLabel = (value: string) => t(`product:settings.members.roles.${strongestRole(value)}`)
  /** Admins manage members; only an owner can remove another owner. Nobody removes themselves here. */
  const removable = (memberRole: WorkspaceRole, memberId: string) =>
    canManage && memberId !== me?.id && (memberRole !== 'owner' || strongestRole(me?.role) === 'owner')

  return (
    <Pane title={title} description={description}>
      {canManage ? (
        <SettingsCard>
          <SettingsCardHeader>
            <SettingsCardTitle>{t('product:settings.members.invite')}</SettingsCardTitle>
            <SettingsCardDescription>{t('product:settings.members.inviteDescription')}</SettingsCardDescription>
          </SettingsCardHeader>
          <SettingsCardContent className="pb-6">
            <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
              <Input
                type="email"
                data-testid="settings-invite-email"
                aria-label={t('product:settings.members.email')}
                placeholder={t('product:settings.members.email')}
                value={email}
                onChange={event => setEmail(event.target.value)}
                className="min-w-0 flex-1 basis-56"
              />
              <Select value={role} onValueChange={value => setRole(value as (typeof INVITE_ROLES)[number])}>
                <SelectTrigger className="w-32" aria-label={t('product:settings.members.role')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INVITE_ROLES.map(value => (
                    <SelectItem key={value} value={value}>
                      {roleLabel(value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="submit"
                data-testid="settings-invite-send"
                disabled={!EMAIL.test(address) || invite.isPending}
              >
                <Icons.MailPlus />
                {t('product:settings.members.send')}
              </Button>
            </form>
          </SettingsCardContent>
        </SettingsCard>
      ) : null}

      <SettingsCard>
        <SettingsCardHeader>
          <SettingsCardTitle>
            {t('product:settings.members.count', { count: workspace.members.length })}
          </SettingsCardTitle>
        </SettingsCardHeader>
        <SettingsCardContent className="pb-6">
          <ul className="divide-border divide-y" data-testid="settings-members">
            {workspace.members.map(member => {
              const memberRole = strongestRole(member.role)
              const label = member.user.name || member.user.email
              return (
                <li key={member.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <Avatar className="size-8">
                    {member.user.image ? <AvatarImage src={member.user.image} alt="" /> : null}
                    <AvatarFallback>{label.trim().charAt(0).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1">
                    <span className="text-foreground block truncate text-sm font-medium">
                      {label}
                      {member.id === me?.id ? (
                        <span className="text-muted-foreground font-normal">
                          {' '}
                          · {t('product:settings.members.you')}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-muted-foreground block truncate text-xs">{member.user.email}</span>
                  </span>
                  <Badge variant={memberRole === 'owner' ? 'success' : 'glass'}>{roleLabel(member.role)}</Badge>
                  {removable(memberRole, member.id) ? (
                    <Confirm
                      trigger={
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={t('product:settings.members.remove', { name: label })}
                          data-testid={`settings-member-remove-${member.id}`}
                        >
                          <Icons.Trash />
                        </Button>
                      }
                      title={t('product:settings.members.remove', { name: label })}
                      body={t('product:settings.members.removeConfirm', { name: label, workspace: workspace.name })}
                      action={t('product:settings.members.removeAction')}
                      onConfirm={() => remove.mutate({ organizationId: workspace.id, memberIdOrEmail: member.id })}
                    />
                  ) : null}
                </li>
              )
            })}
          </ul>
        </SettingsCardContent>
      </SettingsCard>

      {pending.length > 0 ? (
        <SettingsCard>
          <SettingsCardHeader>
            <SettingsCardTitle>{t('product:settings.members.pending')}</SettingsCardTitle>
          </SettingsCardHeader>
          <SettingsCardContent className="pb-6">
            <ul className="divide-border divide-y" data-testid="settings-invitations">
              {pending.map(invitation => (
                <li key={invitation.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="text-foreground min-w-0 flex-1 truncate text-sm">{invitation.email}</span>
                  <Badge variant="glass">{roleLabel(invitation.role)}</Badge>
                  {canManage ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      data-testid={`settings-invitation-cancel-${invitation.id}`}
                      disabled={cancel.isPending}
                      onClick={() => cancel.mutate({ invitationId: invitation.id })}
                    >
                      {t('product:settings.members.cancel')}
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </SettingsCardContent>
        </SettingsCard>
      ) : null}
    </Pane>
  )
}
