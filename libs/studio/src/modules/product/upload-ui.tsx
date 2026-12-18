import type { ChangeEvent, DragEvent, ReactNode } from 'react'
import type { UploadItem } from './uploads'

import { useCallback, useEffect, useRef, useState } from 'react'

import { NO_PROJECT } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icons,
  Label,
  Progress,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@libs/ui-web'

import { useCreateDoc } from './doc/studio-page'
import { toggled } from './library/library-state'
import { useLibraryReferences } from './library/use-library'
import { droppedFiles, pickedFolderFiles, useUploads } from './uploads'

const ACCEPT = 'image/*,video/*,audio/*,.md,.markdown,.txt,text/plain,text/markdown,text/html'

/** 顶栏的「New」：上传文件或整个文件夹。 */
export function UploadMenu() {
  const { t } = useTranslation(['product'])
  const uploads = useUploads()
  const files = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const createDoc = useCreateDoc()
  const onFiles = (event: ChangeEvent<HTMLInputElement>) => {
    uploads.add(Array.from(event.target.files ?? []))
    event.target.value = ''
  }
  const onFolder = (event: ChangeEvent<HTMLInputElement>) => {
    uploads.add(pickedFolderFiles(event.target.files ?? []))
    event.target.value = ''
  }
  return (
    <>
      <input
        ref={files}
        type="file"
        multiple
        hidden
        accept={ACCEPT}
        onChange={onFiles}
        data-testid="product-upload-input"
      />
      <input
        ref={folder}
        type="file"
        multiple
        hidden
        onChange={onFolder}
        data-testid="product-upload-folder-input"
        // React 的类型里没有这个属性；Chrome、Edge、Safari、Firefox 都支持。
        {...({ webkitdirectory: '' } as object)}
      />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button className="rounded-full">{t('product:topbar.new')}</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem disabled={createDoc.isPending} onSelect={() => createDoc.mutate({})}>
            <Icons.FileText className="size-4" />
            {t('product:studio.document')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => files.current?.click()}>
            <Icons.Upload className="size-4" />
            {t('product:upload.files')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => folder.current?.click()}>
            <Icons.Folder className="size-4" />
            {t('product:upload.folder')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

/** 把文件或文件夹拖到产品区域任意位置即上传。 */
export function DropZone({ children }: { children: ReactNode }) {
  const { t } = useTranslation(['product'])
  const { add } = useUploads()
  const depth = useRef(0)
  const [over, setOver] = useState(false)
  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files')
  const onDrop = useCallback(
    (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      depth.current = 0
      setOver(false)
      // 文件夹条目只能在事件处理期间取出，所以这里同步调用，结果异步返回。
      void droppedFiles(event.dataTransfer).then(add)
    },
    [add]
  )
  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col gap-3 max-md:gap-2"
      onDragEnter={event => {
        if (!hasFiles(event)) return
        depth.current += 1
        setOver(true)
      }}
      onDragLeave={event => {
        if (!hasFiles(event)) return
        depth.current = Math.max(0, depth.current - 1)
        if (depth.current === 0) setOver(false)
      }}
      onDragOver={event => {
        if (hasFiles(event)) event.preventDefault()
      }}
      onDrop={onDrop}
    >
      {children}
      {over && (
        <div className="glass-strong border-primary text-foreground pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-3 rounded-[20px] border-2 border-dashed text-base font-medium">
          <Icons.Upload className="size-5" />
          {t('product:library.dropHint')}
        </div>
      )}
    </div>
  )
}

/** 一次添加多个文件时，先选好它们入库的项目和标签。 */
export function UploadDialog() {
  const { t } = useTranslation(['product'])
  const { pending, confirmPending, cancelPending } = useUploads()
  const { projects, tags } = useLibraryReferences()
  const [projectId, setProjectId] = useState<string>(NO_PROJECT)
  const [tagIds, setTagIds] = useState<string[]>([])
  const open = pending !== null
  // 每一批从「不归入项目、不带标签」开始，不沿用上一批的选择。
  useEffect(() => {
    if (open) {
      setProjectId(NO_PROJECT)
      setTagIds([])
    }
  }, [open])
  const count = pending?.files.length ?? 0
  const rejected = pending?.rejected ?? 0

  return (
    <Dialog open={open} onOpenChange={next => !next && cancelPending()}>
      <DialogContent className="sm:max-w-md" data-testid="upload-dialog">
        <DialogHeader>
          <DialogTitle>{t('product:upload.title', { count })}</DialogTitle>
          <DialogDescription>{t('product:upload.description')}</DialogDescription>
        </DialogHeader>
        {rejected > 0 && (
          <p className="text-destructive text-sm" role="alert">
            {t('product:upload.rejected', { count: rejected })}
          </p>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="upload-project">{t('product:upload.project')}</Label>
          <Select value={projectId} onValueChange={setProjectId}>
            <SelectTrigger id="upload-project" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_PROJECT}>{t('product:library.project.none')}</SelectItem>
              {projects.map(project => (
                <SelectItem key={project.id} value={project.id}>
                  {project.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {tags.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium" id="upload-tags-label">
              {t('product:upload.tags')}
            </span>
            <div
              role="group"
              aria-labelledby="upload-tags-label"
              className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto"
            >
              {tags.map(tag => (
                <button
                  key={tag.id}
                  type="button"
                  aria-pressed={tagIds.includes(tag.id)}
                  onClick={() => setTagIds(current => toggled(current, tag.id))}
                  className="glass text-muted-foreground aria-pressed:text-foreground aria-pressed:ring-primary focus-visible:ring-ring flex h-7 items-center rounded-full px-3 text-sm outline-none focus-visible:ring-2 aria-pressed:ring-1"
                >
                  {tag.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={cancelPending}>
            {t('product:upload.cancel')}
          </Button>
          <Button
            disabled={count === 0}
            onClick={() => confirmPending({ projectId: projectId === NO_PROJECT ? null : projectId, tagIds })}
          >
            {t('product:upload.confirm', { count })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const ACTIVE: ReadonlyArray<UploadItem['state']> = ['queued', 'uploading', 'waiting']

function itemText(item: UploadItem, t: (key: string, options?: Record<string, unknown>) => string): string {
  const name = { name: item.name }
  if (item.state === 'rejected') {
    return t(
      item.rejection === 'tooLarge' ? 'product:library.uploadTooLarge' : 'product:library.uploadUnsupported',
      name
    )
  }
  if (item.state === 'failed') return t('product:library.uploadFailed', name)
  if (item.state === 'queued') return t('product:library.uploadQueued', name)
  if (item.state === 'waiting') return t('product:library.uploadWaiting', name)
  return t('product:library.uploading', name)
}

/** 右下角的上传列表：进度、排队、断网后等待续传、失败重试、取消。传完的不再显示。 */
export function UploadTray() {
  const { t } = useTranslation(['product'])
  const { items, retry, dismiss } = useUploads()
  const visible = items.filter(item => item.state !== 'done')
  if (visible.length === 0) return null
  const remaining = visible.filter(item => ACTIVE.includes(item.state)).length
  const total = items.length
  return (
    <section
      aria-label={t('product:topbar.activity')}
      className="glass-strong shadow-glass-float fixed right-6 bottom-6 z-30 flex max-h-80 w-80 flex-col gap-3 rounded-[20px] p-4 max-md:right-3 max-md:bottom-20 max-md:w-[calc(100vw-1.5rem)]"
    >
      {total > 1 && remaining > 0 && (
        <p className="text-muted-foreground text-xs" role="status" data-testid="upload-summary">
          {t('product:library.uploadSummary', { done: total - visible.length, total })}
        </p>
      )}
      <ul className="flex min-h-0 flex-col gap-3 overflow-y-auto">
        {visible.map(item => {
          const problem = item.state === 'failed' || item.state === 'rejected'
          return (
            <li key={item.key} className="flex flex-col gap-1.5 text-sm" data-state={item.state}>
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate',
                    problem && 'text-destructive',
                    item.state === 'queued' && 'text-muted-foreground'
                  )}
                  role={problem ? 'alert' : undefined}
                >
                  {itemText(item, t)}
                </span>
                {(item.state === 'uploading' || item.state === 'waiting') && (
                  <span className="text-muted-foreground tabular-nums">
                    {t('product:library.uploadProgress', { percent: item.percent })}
                  </span>
                )}
                {item.state === 'failed' && (
                  <Button variant="outline" size="xs" onClick={() => retry(item.key)}>
                    {t('product:library.uploadRetry')}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t(problem ? 'product:library.uploadDismiss' : 'product:library.uploadCancel', {
                    name: item.name
                  })}
                  onClick={() => dismiss(item.key)}
                >
                  <Icons.X />
                </Button>
              </div>
              {(item.state === 'uploading' || item.state === 'waiting') && (
                <Progress value={item.percent} className={cn('h-1', item.state === 'waiting' && 'opacity-50')} />
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
