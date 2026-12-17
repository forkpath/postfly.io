import type { AssetBatchAction, Project, Tag } from '@libs/asset-contract'

import { useState } from 'react'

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
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icons
} from '@libs/ui-web'

export interface BatchBarProps {
  count: number
  trashed: boolean
  pending: boolean
  projects: Project[]
  tags: Tag[]
  onAction(action: AssetBatchAction): void
  onSelectAll(): void
  onClear(): void
}

/** 选中资产后浮在列表底部的操作条。 */
export function BatchBar({ count, trashed, pending, projects, tags, onAction, onSelectAll, onClear }: BatchBarProps) {
  const { t } = useTranslation(['product'])
  const [confirming, setConfirming] = useState(false)
  if (count === 0) return null
  return (
    <>
      <div
        role="toolbar"
        aria-label={t('product:library.batch.label')}
        className="glass-strong shadow-glass-float fixed bottom-6 left-1/2 z-30 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-1.5 overflow-x-auto rounded-full p-1.5 pl-4 max-md:bottom-20"
      >
        <span className="text-foreground shrink-0 text-sm font-medium" role="status">
          {t('product:library.batch.selected', { count })}
        </span>
        <Button variant="ghost" size="sm" onClick={onSelectAll}>
          {t('product:library.batch.selectAll')}
        </Button>
        {trashed ? (
          <>
            <Button variant="outline" size="sm" disabled={pending} onClick={() => onAction({ type: 'restore' })}>
              <Icons.Undo2 />
              {t('product:library.trash.restore')}
            </Button>
            <Button variant="destructive" size="sm" disabled={pending} onClick={() => setConfirming(true)}>
              <Icons.Trash />
              {t('product:library.trash.purge')}
            </Button>
          </>
        ) : (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" disabled={pending}>
                  <Icons.Folder />
                  {t('product:library.batch.move')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" className="max-h-72 w-56 overflow-y-auto">
                <DropdownMenuLabel>{t('product:library.batch.moveTo')}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => onAction({ type: 'move', projectId: null })}>
                  {t('product:library.project.none')}
                </DropdownMenuItem>
                {projects.map(project => (
                  <DropdownMenuItem key={project.id} onSelect={() => onAction({ type: 'move', projectId: project.id })}>
                    <span className="truncate">{project.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {(['addTags', 'removeTags'] as const).map(type => (
              <DropdownMenu key={type}>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" disabled={pending || tags.length === 0}>
                    <Icons.Tag />
                    {t(`product:library.batch.${type}`)}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" className="max-h-72 w-56 overflow-y-auto">
                  <DropdownMenuLabel>{t(`product:library.batch.${type}`)}</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {tags.map(tag => (
                    <DropdownMenuItem key={tag.id} onSelect={() => onAction({ type, tagIds: [tag.id] })}>
                      <span className="truncate">{tag.name}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ))}
            <Button variant="outline" size="sm" disabled={pending} onClick={() => onAction({ type: 'trash' })}>
              <Icons.Trash />
              {t('product:library.trash.move')}
            </Button>
          </>
        )}
        <Button variant="ghost" size="icon-sm" aria-label={t('product:library.batch.clear')} onClick={onClear}>
          <Icons.X />
        </Button>
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('product:library.trash.purgeTitle', { count })}</AlertDialogTitle>
            <AlertDialogDescription>{t('product:library.trash.purgeDescription')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('product:library.cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => onAction({ type: 'purge' })}>
              {t('product:library.trash.purge')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
