'use client'

import type { Doc, DocAssignableRole, DocWorkspaceRole } from '@libs/asset-contract'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { docKeys, docMutations, useApiClient } from '@libs/api-client'
import { useTranslation } from '@libs/i18n'
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icons,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@libs/ui-web'

import { authClient } from '../../../lib/auth/client'
import { useWorkspaceId } from '../product-shell'

export interface WorkspaceMember {
  userId: string
  name: string
  email: string
  image: string | null
}

/** Reads the workspace's members whatever envelope the auth client wraps them in. */
export function workspaceMembersOf(response: unknown): WorkspaceMember[] {
  const body = (response as { data?: unknown } | null)?.data ?? response
  const rows = (body as { members?: unknown } | null)?.members ?? body
  if (!Array.isArray(rows)) return []
  return rows.flatMap(row => {
    const member = row as { userId?: unknown; user?: { name?: unknown; email?: unknown; image?: unknown } }
    if (typeof member.userId !== 'string') return []
    return [
      {
        userId: member.userId,
        name: typeof member.user?.name === 'string' ? member.user.name : '',
        email: typeof member.user?.email === 'string' ? member.user.email : '',
        image: typeof member.user?.image === 'string' ? member.user.image : null
      }
    ]
  })
}

const listWorkspaceMembers = async (organizationId: string) =>
  workspaceMembersOf(await authClient.organization.listMembers({ query: { organizationId } }))

const ASSIGNABLE: readonly DocAssignableRole[] = ['editor', 'viewer']

function Person({ name, email, image }: { name: string; email: string; image: string | null }) {
  const label = name || email
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <Avatar className="size-7">
        {image ? <AvatarImage src={image} alt="" /> : null}
        <AvatarFallback>{label.trim().charAt(0).toUpperCase() || '?'}</AvatarFallback>
      </Avatar>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{label}</span>
        {name ? <span className="text-muted-foreground block truncate text-xs">{email}</span> : null}
      </span>
    </span>
  )
}

export interface ShareDialogProps {
  doc: Doc
  open: boolean
  onOpenChange(open: boolean): void
  /** Replaceable in tests; the real one asks the auth service. */
  listMembers?: (organizationId: string) => Promise<WorkspaceMember[]>
}

/**
 * Who can open the document: one setting for the whole workspace plus named people with their own
 * access. Everyone can see the list; only the owner can change it.
 */
export function ShareDialog({ doc, open, onOpenChange, listMembers = listWorkspaceMembers }: ShareDialogProps) {
  const { t } = useTranslation(['product'])
  const api = useApiClient()
  const client = useQueryClient()
  const organizationId = useWorkspaceId()
  const scope = { organizationId }
  const owner = doc.role === 'owner'
  const [adding, setAdding] = useState('')

  const options = {
    onSuccess: (next: Doc) => client.setQueryData(docKeys.doc(organizationId, doc.id), next)
  }
  const share = useMutation(docMutations.share.options(api, scope, options))
  const setMember = useMutation(docMutations.setMember.options(api, scope, options))
  const removeMember = useMutation(docMutations.removeMember.options(api, scope, options))
  const pending = share.isPending || setMember.isPending || removeMember.isPending
  const failed = share.isError || setMember.isError || removeMember.isError

  const workspace = useQuery({
    queryKey: ['product', 'workspace-members', organizationId],
    queryFn: () => listMembers(organizationId),
    enabled: open && owner,
    staleTime: 60_000
  })
  const listed = new Set(doc.members.map(member => member.userId))
  const candidates = (workspace.data ?? []).filter(member => !listed.has(member.userId))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="doc-share-dialog">
        <DialogHeader>
          <DialogTitle>{t('product:doc.share.title')}</DialogTitle>
          <DialogDescription>
            {t(owner ? 'product:doc.share.description' : 'product:doc.share.ownerOnly')}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center gap-3">
          <span className="border-border border flex size-7 items-center justify-center rounded-full">
            <Icons.Users className="size-4" />
          </span>
          <span className="flex-1 text-sm font-medium">{t('product:doc.share.workspace')}</span>
          <Select
            value={doc.workspaceRole}
            disabled={!owner || pending}
            onValueChange={value => share.mutate({ id: doc.id, workspaceRole: value as DocWorkspaceRole })}
          >
            <SelectTrigger className="w-32" aria-label={t('product:doc.share.workspace')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ASSIGNABLE.map(role => (
                <SelectItem key={role} value={role}>
                  {t(`product:doc.share.role.${role}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <section className="flex flex-col gap-2" aria-labelledby="doc-share-people">
          <h3 id="doc-share-people" className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">
            {t('product:doc.share.people')}
          </h3>
          {doc.members.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('product:doc.share.none')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {doc.members.map(member => {
                const name = member.name || member.email
                return (
                  <li key={member.userId} className="flex items-center gap-2" data-role={member.role}>
                    <Person name={member.name} email={member.email} image={member.image} />
                    {member.role === 'owner' || !owner ? (
                      <span className="text-muted-foreground text-sm">
                        {t(`product:doc.share.role.${member.role}`)}
                      </span>
                    ) : (
                      <>
                        <Select
                          value={member.role}
                          disabled={pending}
                          onValueChange={value =>
                            setMember.mutate({ id: doc.id, userId: member.userId, role: value as DocAssignableRole })
                          }
                        >
                          <SelectTrigger className="w-32" aria-label={t('product:doc.share.roleOf', { name })}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {ASSIGNABLE.map(role => (
                              <SelectItem key={role} value={role}>
                                {t(`product:doc.share.role.${role}`)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={pending}
                          aria-label={t('product:doc.share.remove', { name })}
                          onClick={() => removeMember.mutate({ id: doc.id, userId: member.userId })}
                        >
                          <Icons.X className="size-4" />
                        </Button>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {owner ? (
            candidates.length > 0 ? (
              <Select
                value={adding}
                disabled={pending}
                onValueChange={userId => {
                  setAdding('')
                  setMember.mutate({ id: doc.id, userId, role: 'editor' })
                }}
              >
                <SelectTrigger aria-label={t('product:doc.share.add')}>
                  <SelectValue placeholder={t('product:doc.share.addPlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {candidates.map(member => (
                    <SelectItem key={member.userId} value={member.userId}>
                      {member.name || member.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : workspace.isSuccess ? (
              <p className="text-muted-foreground text-xs">{t('product:doc.share.noCandidates')}</p>
            ) : null
          ) : null}
        </section>

        {failed ? (
          <p className="text-destructive text-sm" role="alert">
            {t('product:doc.share.failed')}
          </p>
        ) : null}
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>{t('product:doc.share.done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
