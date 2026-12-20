'use dom'

import type { DocEditorColors, DocEditorLabels, DocEditorReport, DocTokenAnswer } from './doc-editor-contract'
import type { CollabToken } from '@libs/asset-contract'
import type { CollabSession, CollabSessionOptions } from '@libs/doc-schema/collab'

import { useEffect, useRef, useState } from 'react'

import { Collaboration } from '@tiptap/extension-collaboration'
import { CollaborationCaret } from '@tiptap/extension-collaboration-caret'
import { Placeholder } from '@tiptap/extensions'
import { EditorContent, useEditor } from '@tiptap/react'
import { IndexeddbPersistence } from 'y-indexeddb'

import { createDocExtensions, DOC_FRAGMENT } from '@libs/doc-schema'
import { createCollabSession } from '@libs/doc-schema/collab'

export interface DocEditorDomProps {
  /** The collaboration endpoint, for example wss://app.example.com/collab. */
  endpoint: string
  documentName: string
  /** Keeps one person's offline copy apart from another's on a shared phone. */
  userId: string
  labels: DocEditorLabels
  colors: DocEditorColors
  /** Asks the app for a collaboration token: the app holds the session, the web view does not. */
  fetchToken: () => Promise<DocTokenAnswer>
  /** Tells the page whether the document is connected, saved and editable. */
  onReport: (report: DocEditorReport) => Promise<void>
  dom?: import('expo/dom').DOMProps
}

/** Turns the app's answer back into what the session expects: a token, or an error with a status. */
async function tokenFrom(fetchToken: () => Promise<DocTokenAnswer>): Promise<CollabToken> {
  const answer = await fetchToken()
  if (answer.ok) return answer.token
  throw Object.assign(new Error('The collaboration token was refused'), { status: answer.status ?? undefined })
}

/** The copy kept on the phone. A web view without IndexedDB simply has none. */
const persist: NonNullable<CollabSessionOptions['persist']> = (name, document) => {
  try {
    if (typeof indexedDB === 'undefined') return null
    return new IndexeddbPersistence(name, document)
  } catch {
    return null
  }
}

function styles(colors: DocEditorColors): string {
  return `
    html, body { margin: 0; padding: 0; background: ${colors.background}; color: ${colors.foreground};
      font: 17px/1.6 -apple-system, system-ui, 'Segoe UI', Roboto, sans-serif; -webkit-text-size-adjust: 100%; }
    /* The root element Expo provides lays its children out in a row; this keeps the page one column. */
    .doc { flex: 1; min-width: 0; }
    .toolbar { position: sticky; top: 0; z-index: 2; display: flex; gap: 4px; padding: 8px 16px; overflow-x: auto;
      background: ${colors.background}; border-bottom: 1px solid ${colors.border}; }
    .toolbar button { flex: none; min-width: 40px; height: 40px; padding: 0 10px; border: 0; border-radius: 12px;
      background: transparent; color: ${colors.foreground}; font: inherit; font-size: 16px; }
    .toolbar button[aria-pressed='true'] { background: ${colors.muted}; color: ${colors.primary}; }
    .toolbar button:disabled { opacity: 0.4; }
    .page { padding: 8px 20px 96px; }
    .ProseMirror { min-height: 60vh; outline: none; word-break: break-word; }
    .ProseMirror h1 { margin: 24px 0 8px; font-size: 28px; line-height: 1.25; }
    .ProseMirror h2 { margin: 20px 0 8px; font-size: 22px; line-height: 1.3; }
    .ProseMirror h3, .ProseMirror h4 { margin: 16px 0 6px; font-size: 19px; }
    .ProseMirror p { margin: 8px 0; }
    .ProseMirror ul, .ProseMirror ol { margin: 8px 0; padding-left: 24px; }
    .ProseMirror ul[data-type='taskList'] { list-style: none; padding-left: 0; }
    .ProseMirror ul[data-type='taskList'] li { display: flex; gap: 8px; }
    .ProseMirror ul[data-type='taskList'] li > div { flex: 1; }
    .ProseMirror blockquote { margin: 12px 0; padding-left: 16px; border-left: 2px solid ${colors.border};
      color: ${colors.mutedForeground}; }
    .ProseMirror pre { margin: 12px 0; padding: 12px; overflow-x: auto; border-radius: 12px;
      background: ${colors.muted}; font: 14px/1.5 ui-monospace, Menlo, monospace; }
    .ProseMirror :not(pre) > code { padding: 0 4px; border-radius: 4px; background: ${colors.muted};
      font-family: ui-monospace, Menlo, monospace; font-size: 0.9em; }
    .ProseMirror a { color: ${colors.primary}; text-decoration: underline; }
    .ProseMirror hr { margin: 24px 0; border: 0; border-top: 1px solid ${colors.border}; }
    .ProseMirror img { max-width: 100%; height: auto; }
    .ProseMirror table { width: 100%; margin: 12px 0; border-collapse: collapse; }
    .ProseMirror td, .ProseMirror th { padding: 6px; border: 1px solid ${colors.border}; vertical-align: top; }
    .ProseMirror p.is-editor-empty:first-child::before { content: attr(data-placeholder); float: left; height: 0;
      color: ${colors.mutedForeground}; pointer-events: none; }
    .caret { position: relative; margin: 0 -1px; border-left: 1px solid; border-right: 1px solid;
      pointer-events: none; word-break: normal; }
    .caret > span { position: absolute; top: -18px; left: 0; padding: 2px 6px; border-radius: 6px; color: #fff;
      font-size: 11px; line-height: 1; white-space: nowrap; user-select: none; }
  `
}

/** The name tag that follows another person's caret. */
function caretElement(user: Record<string, unknown>): HTMLElement {
  const color = typeof user['color'] === 'string' ? user['color'] : '#888888'
  const caret = document.createElement('span')
  caret.className = 'caret'
  caret.style.borderColor = color
  const label = document.createElement('span')
  label.style.backgroundColor = color
  label.textContent = typeof user['name'] === 'string' ? user['name'] : ''
  caret.append(label)
  return caret
}

function Editor({
  session,
  user,
  editable,
  labels
}: {
  session: CollabSession
  user: CollabToken['user']
  editable: boolean
  labels: DocEditorLabels
}) {
  const editor = useEditor(
    {
      immediatelyRender: false,
      editable,
      extensions: [
        ...createDocExtensions(),
        Placeholder.configure({ placeholder: labels.placeholder }),
        Collaboration.configure({ document: session.document, field: DOC_FRAGMENT }),
        CollaborationCaret.configure({ provider: session.provider, user, render: caretElement })
      ],
      editorProps: { attributes: { 'aria-label': labels.placeholder } }
    },
    [session]
  )
  // The toolbar shows which marks are on at the caret, so it follows every selection change.
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!editor) return
    const refresh = () => setTick(tick => tick + 1)
    editor.on('transaction', refresh)
    return () => {
      editor.off('transaction', refresh)
    }
  }, [editor])
  useEffect(() => {
    editor?.setEditable(editable)
  }, [editor, editable])

  if (!editor) return null

  const tools = [
    {
      key: 'bold',
      label: labels.bold,
      glyph: 'B',
      active: editor.isActive('bold'),
      run: () => editor.chain().focus().toggleBold().run()
    },
    {
      key: 'italic',
      label: labels.italic,
      glyph: 'I',
      active: editor.isActive('italic'),
      run: () => editor.chain().focus().toggleItalic().run()
    },
    {
      key: 'heading',
      label: labels.heading,
      glyph: 'H',
      active: editor.isActive('heading', { level: 2 }),
      run: () => editor.chain().focus().toggleHeading({ level: 2 }).run()
    },
    {
      key: 'bulletList',
      label: labels.bulletList,
      glyph: '•',
      active: editor.isActive('bulletList'),
      run: () => editor.chain().focus().toggleBulletList().run()
    },
    {
      key: 'taskList',
      label: labels.taskList,
      glyph: '☑',
      active: editor.isActive('taskList'),
      run: () => editor.chain().focus().toggleTaskList().run()
    },
    {
      key: 'quote',
      label: labels.quote,
      glyph: '❝',
      active: editor.isActive('blockquote'),
      run: () => editor.chain().focus().toggleBlockquote().run()
    },
    { key: 'undo', label: labels.undo, glyph: '↶', active: false, run: () => editor.chain().focus().undo().run() }
  ]

  return (
    <>
      {editable ? (
        <div role="toolbar" className="toolbar">
          {tools.map(tool => (
            <button
              key={tool.key}
              type="button"
              aria-label={tool.label}
              aria-pressed={tool.active}
              // Keep the selection and the keyboard: the button must not take focus from the text.
              onMouseDown={event => event.preventDefault()}
              onClick={tool.run}
              style={
                tool.key === 'bold' ? { fontWeight: 700 } : tool.key === 'italic' ? { fontStyle: 'italic' } : undefined
              }
            >
              {tool.glyph}
            </button>
          ))}
        </div>
      ) : null}
      <div className="page">
        <EditorContent editor={editor} />
      </div>
    </>
  )
}

/**
 * The document editor that runs inside the web view: the same schema, shared document and
 * connection as the web editor, with a toolbar sized for a phone. It keeps working without a
 * connection and merges when the connection returns.
 */
export default function DocEditorDom({
  endpoint,
  documentName,
  userId,
  labels,
  colors,
  fetchToken,
  onReport
}: DocEditorDomProps) {
  const [session, setSession] = useState<CollabSession | null>(null)
  const [state, setState] = useState<CollabSession['state'] | null>(null)
  const latest = useRef({ fetchToken, onReport })
  latest.current = { fetchToken, onReport }

  useEffect(() => {
    const created = createCollabSession({
      endpoint,
      documentName,
      fetchToken: () => tokenFrom(() => latest.current.fetchToken()),
      persist: (name, document) => persist(`postfly:${userId}:${name}`, document),
      onChange: setState
    })
    setSession(created)
    setState(created.state)
    return () => {
      created.destroy()
      setSession(null)
      setState(null)
    }
  }, [endpoint, documentName, userId])

  useEffect(() => {
    if (!state) return
    void latest.current.onReport({
      connection: state.connection,
      synced: state.synced,
      localReady: state.localReady,
      pendingChanges: state.pendingChanges,
      canEdit: state.canEdit,
      denied: state.denied
    })
  }, [state])

  // Text is shown once the server's copy has arrived, or the phone's own copy when there is no connection.
  const readable = Boolean(state?.synced) || Boolean(state?.localReady && state.connection === 'offline')
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    if (readable) setOpened(true)
  }, [readable])

  // Without a connection there has been no token yet, so nobody else can see this caret anyway.
  const user =
    state?.user ?? (state?.connection === 'offline' ? { id: userId, name: '', color: '#888888', image: null } : null)

  return (
    <div className="doc">
      <style>{styles(colors)}</style>
      {session && state && user && opened && !state.denied ? (
        // A new name or colour (first token after an offline start) restarts the editor with it.
        <Editor
          key={`${user.name}:${user.color}`}
          session={session}
          user={user}
          editable={state.canEdit}
          labels={labels}
        />
      ) : null}
    </div>
  )
}
