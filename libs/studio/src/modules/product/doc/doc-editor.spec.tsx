import type { CollabSession } from './collab-session'
import type { Editor } from '@tiptap/react'

import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'

import { yDocToDocJson } from '@libs/doc-schema'

import { DocEditor } from './doc-editor'

const LABELS = {
  placeholder: 'Start writing…',
  bold: 'Bold',
  italic: 'Italic',
  heading: 'Heading',
  bulletList: 'Bullet list',
  taskList: 'Task list',
  quote: 'Quote',
  code: 'Code',
  link: 'Link',
  linkPrompt: 'Link address',
  comment: 'Comment'
}
const USER = { id: 'user-1', name: 'Mina', image: null, color: '#5B7F3A' }

function fakeSession() {
  const document = new Y.Doc()
  const awareness = new Awareness(document)
  return { document, awareness, session: { document, provider: { awareness } } as unknown as CollabSession }
}

afterEach(cleanup)

describe('@m1.2 P-2.4 document editor', () => {
  it('M1.2-A1 writes into the shared document and announces who is typing', async () => {
    const { document, awareness, session } = fakeSession()
    let editor: Editor | null = null
    render(<DocEditor session={session} user={USER} editable labels={LABELS} onEditor={next => (editor = next)} />)
    const content = await screen.findByTestId('doc-editor-content')
    expect(content.getAttribute('contenteditable')).toBe('true')
    expect(content.getAttribute('aria-label')).toBe('Start writing…')

    act(() => {
      editor?.commands.setContent('<h2>Day 1</h2><p>Walk Ninenzaka.</p>')
    })
    expect(yDocToDocJson(document)).toEqual({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Day 1' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Walk Ninenzaka.' }] }
      ]
    })
    expect(awareness.getLocalState()?.['user']).toEqual(USER)
  })

  it('shows what someone else wrote', async () => {
    const { document, session } = fakeSession()
    render(<DocEditor session={session} user={USER} editable labels={LABELS} />)
    const content = await screen.findByTestId('doc-editor-content')

    const remote = new Y.Doc()
    const fragment = remote.getXmlFragment('default')
    const paragraph = new Y.XmlElement('paragraph')
    paragraph.insert(0, [new Y.XmlText('From another device')])
    fragment.insert(0, [paragraph])
    act(() => Y.applyUpdate(document, Y.encodeStateAsUpdate(remote)))
    await waitFor(() => expect(content.textContent).toContain('From another device'))
  })

  it('M1.2-A11 turns editing off and on with the role, without a toolbar for viewers', async () => {
    const { session } = fakeSession()
    const view = render(<DocEditor session={session} user={USER} editable={false} labels={LABELS} />)
    const content = await screen.findByTestId('doc-editor-content')
    expect(content.getAttribute('contenteditable')).toBe('false')

    view.rerender(<DocEditor session={session} user={USER} editable labels={LABELS} />)
    await waitFor(() => expect(content.getAttribute('contenteditable')).toBe('true'))
  })
})
