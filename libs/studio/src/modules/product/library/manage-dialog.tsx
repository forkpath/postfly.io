import type { FormEvent } from 'react'
import type { Project, Tag } from '@libs/asset-contract'

import { useState } from 'react'

import { ApiError } from '@libs/api-core'
import { useTranslation } from '@libs/i18n'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icons,
  Input
} from '@libs/ui-web'

import { useReferenceActions } from './use-library'

const NAME_MAX = 60

interface Named {
  id: string
  name: string
}

/** 一组可增、可改名、可删除的名字；项目和标签用同一个列表。 */
function NameList({
  kind,
  items,
  onCreate,
  onRename,
  onDelete
}: {
  kind: 'project' | 'tag'
  items: Named[]
  onCreate(name: string): Promise<unknown>
  onRename(id: string, name: string): Promise<unknown>
  onDelete(id: string): Promise<unknown>
}) {
  const { t } = useTranslation(['product'])
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<Named | null>(null)
  const [error, setError] = useState<string | null>(null)

  const guard = async (work: () => Promise<unknown>, done: () => void) => {
    setError(null)
    try {
      await work()
      done()
    } catch (cause) {
      setError(
        t(
          cause instanceof ApiError && cause.status === 409
            ? 'product:library.manage.duplicate'
            : 'product:library.manage.failed'
        )
      )
    }
  }
  const create = (event: FormEvent) => {
    event.preventDefault()
    const next = name.trim()
    if (next)
      void guard(
        () => onCreate(next),
        () => setName('')
      )
  }
  const rename = (event: FormEvent) => {
    event.preventDefault()
    const next = editing?.name.trim()
    if (!editing || !next) return
    void guard(
      () => onRename(editing.id, next),
      () => setEditing(null)
    )
  }

  return (
    <section className="flex flex-col gap-2" aria-label={t(`product:library.manage.${kind}.title`)}>
      <h3 className="text-foreground text-sm font-semibold">{t(`product:library.manage.${kind}.title`)}</h3>
      <form onSubmit={create} className="flex gap-2">
        <Input
          value={name}
          maxLength={NAME_MAX}
          onChange={event => setName(event.target.value)}
          placeholder={t(`product:library.manage.${kind}.placeholder`)}
          aria-label={t(`product:library.manage.${kind}.placeholder`)}
          className="h-9"
        />
        <Button type="submit" size="sm" className="h-9" disabled={!name.trim()}>
          <Icons.Plus />
          {t('product:library.manage.add')}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}
      <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
        {items.map(item => (
          <li
            key={item.id}
            className="border-border border flex h-10 items-center gap-2 rounded-md pr-1.5 pl-3 text-sm"
          >
            {editing?.id === item.id ? (
              <form onSubmit={rename} className="flex flex-1 gap-2">
                <Input
                  autoFocus
                  value={editing.name}
                  maxLength={NAME_MAX}
                  onChange={event => setEditing({ id: item.id, name: event.target.value })}
                  aria-label={t('product:library.manage.rename', { name: item.name })}
                  className="h-7"
                />
                <Button type="submit" size="xs" className="h-7">
                  {t('product:library.manage.save')}
                </Button>
                <Button type="button" variant="ghost" size="xs" className="h-7" onClick={() => setEditing(null)}>
                  {t('product:library.cancel')}
                </Button>
              </form>
            ) : (
              <>
                <span className="text-foreground flex-1 truncate">{item.name}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('product:library.manage.rename', { name: item.name })}
                  onClick={() => setEditing(item)}
                >
                  <Icons.Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('product:library.manage.delete', { name: item.name })}
                  onClick={() =>
                    void guard(
                      () => onDelete(item.id),
                      () => undefined
                    )
                  }
                >
                  <Icons.Trash />
                </Button>
              </>
            )}
          </li>
        ))}
        {items.length === 0 && (
          <li className="text-muted-foreground py-2 text-sm">{t(`product:library.manage.${kind}.empty`)}</li>
        )}
      </ul>
    </section>
  )
}

export interface ManageDialogProps {
  open: boolean
  onOpenChange(open: boolean): void
  projects: Project[]
  tags: Tag[]
}

/** 管理项目和标签。删除项目或标签不会删除资产，只是解除归类。 */
export function ManageDialog({ open, onOpenChange, projects, tags }: ManageDialogProps) {
  const { t } = useTranslation(['product'])
  const actions = useReferenceActions()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('product:library.manage.title')}</DialogTitle>
          <DialogDescription>{t('product:library.manage.description')}</DialogDescription>
        </DialogHeader>
        <NameList
          kind="project"
          items={projects}
          onCreate={name => actions.createProject.mutateAsync({ name })}
          onRename={(id, name) => actions.updateProject.mutateAsync({ id, name })}
          onDelete={id => actions.deleteProject.mutateAsync({ id })}
        />
        <NameList
          kind="tag"
          items={tags}
          onCreate={name => actions.createTag.mutateAsync({ name })}
          onRename={(id, name) => actions.updateTag.mutateAsync({ id, name })}
          onDelete={id => actions.deleteTag.mutateAsync({ id })}
        />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('product:library.manage.done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export interface SaveViewDialogProps {
  open: boolean
  onOpenChange(open: boolean): void
  /** 返回 false 表示重名。 */
  onSave(name: string): Promise<'saved' | 'duplicate' | 'limit' | 'failed'>
}

/** 把当前筛选条件存成一个视图。 */
export function SaveViewDialog({ open, onOpenChange, onSave }: SaveViewDialogProps) {
  const { t } = useTranslation(['product'])
  const [name, setName] = useState('')
  const [problem, setProblem] = useState<'duplicate' | 'limit' | 'failed' | null>(null)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const next = name.trim()
    if (!next) return
    const result = await onSave(next)
    if (result === 'saved') {
      setName('')
      setProblem(null)
      onOpenChange(false)
    } else setProblem(result)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={event => void submit(event)} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('product:library.views.saveTitle')}</DialogTitle>
            <DialogDescription>{t('product:library.views.saveDescription')}</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={name}
            maxLength={NAME_MAX}
            onChange={event => setName(event.target.value)}
            placeholder={t('product:library.views.name')}
            aria-label={t('product:library.views.name')}
          />
          {problem && (
            <p role="alert" className="text-destructive text-sm">
              {t(`product:library.views.${problem}`)}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('product:library.cancel')}
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              {t('product:library.views.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
