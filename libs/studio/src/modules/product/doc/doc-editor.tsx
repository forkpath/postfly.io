'use client'

import type { CollabSession } from './collab-session'
import type { CollabToken } from '@libs/asset-contract'
import type { Editor } from '@tiptap/react'

import { useEffect } from 'react'

import { Collaboration } from '@tiptap/extension-collaboration'
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret'
import { Placeholder } from '@tiptap/extensions'
import { EditorContent, useEditor } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'

import { createDocExtensions, DOC_FRAGMENT } from '@libs/doc-schema'
import { cn } from '@libs/ui-core'
import { Icons } from '@libs/ui-web'

export interface DocEditorLabels {
  placeholder: string
  bold: string
  italic: string
  heading: string
  bulletList: string
  taskList: string
  quote: string
  code: string
  link: string
  linkPrompt: string
  comment: string
}

export interface DocEditorProps {
  session: CollabSession
  user: CollabToken['user']
  editable: boolean
  labels: DocEditorLabels
  /** Hands the editor to the page for its outline, word count and title focus. */
  onEditor?: (editor: Editor | null) => void
  /** Starts a comment on the selected text; without it the menu offers no comment button. */
  onComment?: () => void
}

/** The name tag that follows another person's caret. */
function caretElement(user: Record<string, unknown>): HTMLElement {
  const color = typeof user['color'] === 'string' ? user['color'] : '#888888'
  const caret = document.createElement('span')
  caret.className = 'relative -mx-px border-x pointer-events-none break-normal'
  caret.style.borderColor = color
  caret.setAttribute('data-testid', 'doc-remote-caret')
  const label = document.createElement('span')
  label.className =
    'absolute -top-5 left-0 rounded-md px-1.5 py-0.5 text-[11px] leading-none font-medium whitespace-nowrap text-white select-none'
  label.style.backgroundColor = color
  label.textContent = typeof user['name'] === 'string' ? user['name'] : ''
  caret.append(label)
  return caret
}

const PROSE = cn(
  'text-foreground mx-auto w-full max-w-[720px] text-[17px] leading-[1.65]',
  '[&_.ProseMirror]:min-h-[60vh] [&_.ProseMirror]:outline-none',
  '[&_h1]:mt-8 [&_h1]:mb-3 [&_h1]:text-4xl [&_h1]:leading-tight [&_h1]:font-bold',
  '[&_h2]:mt-7 [&_h2]:mb-2 [&_h2]:text-2xl [&_h2]:font-semibold',
  '[&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:text-xl [&_h3]:font-semibold',
  '[&_h4]:mt-5 [&_h4]:mb-1 [&_h4]:text-lg [&_h4]:font-semibold',
  '[&_p]:my-2 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6',
  '[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0',
  '[&_ul[data-type=taskList]_li]:flex [&_ul[data-type=taskList]_li]:gap-2',
  '[&_ul[data-type=taskList]_li>div]:flex-1',
  '[&_blockquote]:border-border [&_blockquote]:text-muted-foreground [&_blockquote]:my-3 [&_blockquote]:border-l-2 [&_blockquote]:pl-4',
  '[&_pre]:bg-muted [&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:p-4 [&_pre]:font-mono [&_pre]:text-sm',
  '[&_:not(pre)>code]:bg-muted [&_:not(pre)>code]:rounded [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.9em]',
  '[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2',
  '[&_hr]:border-border [&_hr]:my-6',
  '[&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border-border [&_td]:border [&_td]:p-2 [&_td]:align-top',
  '[&_th]:border-border [&_th]:bg-muted [&_th]:border [&_th]:p-2 [&_th]:text-left [&_th]:font-semibold',
  // The placeholder shows on the first empty line only.
  '[&_p.is-editor-empty:first-child]:before:text-muted-foreground [&_p.is-editor-empty:first-child]:before:pointer-events-none',
  '[&_p.is-editor-empty:first-child]:before:float-left [&_p.is-editor-empty:first-child]:before:h-0',
  '[&_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]'
)

/**
 * The collaborative rich-text editor. Text lives in the session's shared document, so everything
 * typed here reaches the other people in the document and the copy kept in the browser.
 */
export function DocEditor({ session, user, editable, labels, onEditor, onComment }: DocEditorProps) {
  const editor = useEditor(
    {
      immediatelyRender: false,
      editable,
      extensions: [
        ...createDocExtensions(),
        Placeholder.configure({ placeholder: labels.placeholder }),
        Collaboration.configure({ document: session.document, field: DOC_FRAGMENT }),
        CollaborationCaret.configure({
          provider: session.provider,
          user: { id: user.id, name: user.name, color: user.color, image: user.image },
          render: caretElement
        })
      ],
      editorProps: { attributes: { 'aria-label': labels.placeholder, 'data-testid': 'doc-editor-content' } }
    },
    [session]
  )

  useEffect(() => {
    editor?.setEditable(editable)
  }, [editor, editable])

  useEffect(() => {
    onEditor?.(editor)
    return () => onEditor?.(null)
  }, [editor, onEditor])

  if (!editor) return null

  const setLink = () => {
    const current = (editor.getAttributes('link')['href'] as string | undefined) ?? ''
    const href = window.prompt(labels.linkPrompt, current)
    if (href === null) return
    if (href.trim() === '') editor.chain().focus().extendMarkRange('link').unsetLink().run()
    else editor.chain().focus().extendMarkRange('link').setLink({ href: href.trim() }).run()
  }

  const tools: Array<{ key: string; label: string; icon: React.ReactNode; active: boolean; run: () => void }> = [
    {
      key: 'bold',
      label: labels.bold,
      icon: <Icons.Bold className="size-4" />,
      active: editor.isActive('bold'),
      run: () => editor.chain().focus().toggleBold().run()
    },
    {
      key: 'italic',
      label: labels.italic,
      icon: <Icons.Italic className="size-4" />,
      active: editor.isActive('italic'),
      run: () => editor.chain().focus().toggleItalic().run()
    },
    {
      key: 'heading',
      label: labels.heading,
      icon: <Icons.Heading2 className="size-4" />,
      active: editor.isActive('heading', { level: 2 }),
      run: () => editor.chain().focus().toggleHeading({ level: 2 }).run()
    },
    {
      key: 'bulletList',
      label: labels.bulletList,
      icon: <Icons.List className="size-4" />,
      active: editor.isActive('bulletList'),
      run: () => editor.chain().focus().toggleBulletList().run()
    },
    {
      key: 'taskList',
      label: labels.taskList,
      icon: <Icons.ListChecks className="size-4" />,
      active: editor.isActive('taskList'),
      run: () => editor.chain().focus().toggleTaskList().run()
    },
    {
      key: 'quote',
      label: labels.quote,
      icon: <Icons.Quote className="size-4" />,
      active: editor.isActive('blockquote'),
      run: () => editor.chain().focus().toggleBlockquote().run()
    },
    {
      key: 'code',
      label: labels.code,
      icon: <Icons.Code className="size-4" />,
      active: editor.isActive('code'),
      run: () => editor.chain().focus().toggleCode().run()
    },
    {
      key: 'link',
      label: labels.link,
      icon: <Icons.Link className="size-4" />,
      active: editor.isActive('link'),
      run: setLink
    },
    ...(onComment
      ? [
          {
            key: 'comment',
            label: labels.comment,
            icon: <Icons.MessageCircle className="size-4" />,
            active: false,
            run: onComment
          }
        ]
      : [])
  ]

  return (
    <div className={PROSE}>
      {editable ? (
        <BubbleMenu editor={editor}>
          <div
            role="toolbar"
            className="glass flex items-center gap-0.5 rounded-full p-1 shadow-lg"
            data-testid="doc-bubble-menu"
          >
            {tools.map(tool => (
              <button
                key={tool.key}
                type="button"
                aria-label={tool.label}
                aria-pressed={tool.active}
                title={tool.label}
                // Keep the selection: the button must not take focus from the text.
                onMouseDown={event => event.preventDefault()}
                onClick={tool.run}
                className={cn(
                  'hover:bg-accent flex size-8 items-center justify-center rounded-full',
                  tool.active && 'bg-accent text-primary'
                )}
              >
                {tool.icon}
              </button>
            ))}
          </div>
        </BubbleMenu>
      ) : null}
      <EditorContent editor={editor} />
    </div>
  )
}
