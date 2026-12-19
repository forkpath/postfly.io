import type { APIRequestContext, Browser, BrowserContext, Page, WebSocketRoute } from '@playwright/test'

import { expect, test } from '@playwright/test'

/* eslint-disable playwright/no-skipped-test -- needs two seeded accounts, the engine, pulse and the databases */

const apiBaseURL = process.env['E2E_API_BASE_URL'] ?? 'http://localhost:8000'
const origin = new URL(process.env['BASE_URL'] ?? apiBaseURL).origin
const ownerEmail = process.env['E2E_OWNER_EMAIL']
const ownerPassword = process.env['E2E_OWNER_PASSWORD']
const memberEmail = process.env['E2E_MEMBER_EMAIL']
const memberPassword = process.env['E2E_MEMBER_PASSWORD']

async function signIn(request: APIRequestContext, email: string | undefined, password: string | undefined) {
  const response = await request.post(`${apiBaseURL}/api/auth/sign-in/email`, {
    headers: { Origin: origin },
    data: { email, password, rememberMe: false }
  })
  expect(response.ok(), `sign in: ${response.status()} ${await response.text()}`).toBe(true)
}

async function auth<T>(request: APIRequestContext, method: 'get' | 'post', path: string, data?: object): Promise<T> {
  const response = await request[method](`${apiBaseURL}/api/auth/organization/${path}`, {
    headers: { Origin: origin },
    data
  })
  expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBe(true)
  return (await response.json()) as T
}

/**
 * Puts the second account in the first account's workspace (invited and accepted through the same
 * API the product uses) and makes that workspace the one the second account opens.
 */
async function shareWorkspace(owner: APIRequestContext, member: APIRequestContext): Promise<string> {
  const [workspace] = await auth<Array<{ id: string }>>(owner, 'get', 'list')
  const organizationId = workspace.id
  const { members } = await auth<{ members: Array<{ user: { email: string } }> }>(
    owner,
    'get',
    `list-members?organizationId=${organizationId}`
  )
  const joined = members.filter(entry => entry.user.email === memberEmail).length
  const pending = await auth<Array<{ id: string; organizationId: string }>>(member, 'get', 'list-user-invitations')
  const waiting = pending.filter(invitation => invitation.organizationId === organizationId)
  const invitationIds = [
    ...waiting.map(invitation => invitation.id),
    ...(joined + waiting.length === 0
      ? [
          (
            await auth<{ id: string }>(owner, 'post', 'invite-member', {
              email: memberEmail,
              role: 'member',
              organizationId
            })
          ).id
        ]
      : [])
  ]
  for (const invitationId of invitationIds.slice(0, 1 - joined)) {
    await auth(member, 'post', 'accept-invitation', { invitationId })
  }
  await auth(member, 'post', 'set-active', { organizationId })
  return organizationId
}

async function openAs(browser: Browser, email: string | undefined, password: string | undefined) {
  const context = await browser.newContext()
  await signIn(context.request, email, password)
  return context
}

const editorOf = (page: Page) => page.getByTestId('doc-editor-content')

/** Creates a document from Studio as the owner and returns its address. */
async function createDoc(page: Page, title: string): Promise<string> {
  await page.goto('/studio')
  await page.getByTestId('studio-new-doc').click()
  await expect(page).toHaveURL(/\/studio\/[^/]+$/)
  await expect(page.getByTestId('doc-status')).toHaveAttribute('data-status', 'saved')
  const field = page.getByTestId('doc-title')
  await field.fill(title)
  await field.press('Enter')
  await expect(field).toHaveValue(title)
  return new URL(page.url()).pathname
}

/** Deletes the document for good so runs do not pile up. */
async function removeDoc(request: APIRequestContext, organizationId: string, path: string) {
  const asset = `${apiBaseURL}/api/v1/organizations/${organizationId}/assets/${path.split('/').pop()}`
  await request.delete(asset, { headers: { Origin: origin } })
  await request.delete(`${asset}/permanent`, { headers: { Origin: origin } })
}

test.describe('@m1.2 document editor', () => {
  test.skip(!ownerEmail || !ownerPassword, 'E2E owner credentials are required')
  test.skip(!memberEmail || !memberPassword, 'E2E member credentials are required')

  let owner: BrowserContext
  let member: BrowserContext
  let organizationId: string

  test.beforeEach(async ({ browser }) => {
    owner = await openAs(browser, ownerEmail, ownerPassword)
    member = await openAs(browser, memberEmail, memberPassword)
    // A new account gets its workspace the first time it opens the product, so open it once.
    const first = await owner.newPage()
    await first.goto('/studio')
    await expect(first.getByTestId('studio-new-doc')).toBeVisible()
    await first.close()
    organizationId = await shareWorkspace(owner.request, member.request)
  })

  test.afterEach(async () => {
    await owner.close()
    await member.close()
  })

  // M1.2-A1：两个浏览器打开同一篇文档，一方输入，另一方 1 秒内看到，并能看到对方的光标和头像。
  test('P-2.4 M1.2-A1 M1.2-A7 two people edit one document and see each other within a second', async () => {
    // The search step waits for the save, the worker and the next indexing pass.
    test.setTimeout(90_000)
    const first = await owner.newPage()
    const title = `e2e-doc-${Date.now()}`
    const path = await createDoc(first, title)

    await editorOf(first).click()
    await first.keyboard.type('# Kyoto in 3 days')
    await first.keyboard.press('Enter')
    await first.keyboard.type('Be at the Yasaka Pagoda by 7 a.m.')
    await expect(first.getByTestId('doc-outline').getByRole('button', { name: 'Kyoto in 3 days' })).toBeVisible()
    await expect(first.getByTestId('doc-word-count')).toContainText('13 words')

    const second = await member.newPage()
    await second.goto(path)
    await expect(second.getByTestId('doc-title')).toHaveValue(title)
    await expect(editorOf(second)).toContainText('Be at the Yasaka Pagoda by 7 a.m.')
    await expect(second.getByRole('heading', { level: 1, name: 'Kyoto in 3 days' })).toBeVisible()

    // Both faces show in both top bars, and the status line counts both people.
    for (const page of [first, second]) {
      await expect(page.getByTestId('doc-presence').getByRole('listitem')).toHaveCount(2)
      await expect(page.getByTestId('doc-status')).toContainText('2 editing')
    }

    // What one types reaches the other inside a second, in both directions.
    await editorOf(second).click()
    await second.keyboard.press('Control+End')
    await second.keyboard.type(' The lanes are yours.')
    await expect(editorOf(first)).toContainText('The lanes are yours.', { timeout: 1000 })
    await first.keyboard.type(' Go early.')
    await expect(editorOf(second)).toContainText('Go early.', { timeout: 1000 })

    // Each sees the other's caret with their name on it.
    await expect(first.getByTestId('doc-remote-caret')).toHaveCount(1)
    await expect(second.getByTestId('doc-remote-caret')).toHaveCount(1)
    await expect(second.getByTestId('doc-remote-caret')).toContainText('developer')
    await first.screenshot({ path: test.info().outputPath('doc-editor-two-people.png') })

    // M1.2-A7: a word that only appears in the body finds the document in Library once it is saved.
    const token = `ref${Date.now()}`
    await first.keyboard.type(` Booking ${token}.`)
    await expect(first.getByTestId('doc-status')).toHaveAttribute('data-status', 'saved')
    const library = await owner.newPage()
    await expect(async () => {
      // A fresh page each time: the list keeps an earlier empty answer for the same words.
      await library.goto('/library')
      await library.getByRole('searchbox', { name: 'Search by name' }).fill(token)
      await expect(library.getByRole('article')).toHaveCount(1, { timeout: 3000 })
    }).toPass({ timeout: 30_000 })
    await expect(library.getByRole('article')).toContainText(title)
    await library.close()

    // The document is in Studio's list and opens from there.
    await second.goto('/studio')
    await second.getByRole('link', { name: `Open ${title}` }).click()
    await expect(editorOf(second)).toContainText('Go early.')

    await removeDoc(owner.request, organizationId, path)
  })

  // M1.2-A2 / A3：断线期间的修改留在本机，刷新后还在，恢复连接后与对方的修改合并。
  test('P-2.4 M1.2-A2 M1.2-A3 offline edits survive a reload and merge on reconnect', async () => {
    // Four page loads and two waits for the editor to notice it is cut off: 20 to 25 s on a quiet
    // CI runner, which leaves the default 30 s no room on a busy one.
    test.setTimeout(60_000)
    const first = await owner.newPage()
    const path = await createDoc(first, `e2e-offline-${Date.now()}`)
    await editorOf(first).click()
    await first.keyboard.type('Shared start.')
    const second = await member.newPage()
    await second.goto(path)
    await expect(editorOf(second)).toContainText('Shared start.')

    // The owner loses the collaboration server; the page itself still loads.
    const line = {
      cut: (socket: WebSocketRoute) => void socket.close(),
      restored: (socket: WebSocketRoute) => void socket.connectToServer()
    }
    let state: keyof typeof line = 'cut'
    await owner.routeWebSocket(/\/collab/, socket => line[state](socket))
    await first.reload()
    await expect(first.getByTestId('doc-status')).toHaveAttribute('data-status', 'offline')
    await expect(editorOf(first)).toContainText('Shared start.')

    await editorOf(first).click()
    await first.keyboard.press('Control+End')
    await first.keyboard.type(' Written offline.')
    await editorOf(second).click()
    await second.keyboard.type(' Written online.')
    await expect(editorOf(second)).not.toContainText('Written offline.')

    // A reload while still cut off keeps the offline text: it was stored in the browser.
    await first.reload()
    await expect(first.getByTestId('doc-status')).toHaveAttribute('data-status', 'offline')
    await expect(editorOf(first)).toContainText('Shared start. Written offline.')
    await expect(editorOf(first)).not.toContainText('Written online.')

    // Back online, both sides end up with both edits.
    state = 'restored'
    await first.reload()
    await expect(first.getByTestId('doc-status')).toHaveAttribute('data-status', 'saved')
    for (const page of [first, second]) {
      for (const text of ['Shared start.', 'Written offline.', 'Written online.']) {
        await expect(editorOf(page)).toContainText(text)
      }
    }

    await removeDoc(owner.request, organizationId, path)
  })

  // M1.2-A5：保存一个版本后继续改，恢复这个版本时，所有协作者看到的都是恢复后的内容，恢复前的内容也留着。
  test('P-2.4 M1.2-A5 a saved version is restored for everyone and nothing written since is lost', async () => {
    const first = await owner.newPage()
    const path = await createDoc(first, `e2e-versions-${Date.now()}`)
    await editorOf(first).click()
    await first.keyboard.type('The plan as agreed.')
    await expect(first.getByTestId('doc-status')).toHaveAttribute('data-status', 'saved')

    await first.getByTestId('doc-history-button').click()
    const history = first.getByTestId('doc-history')
    await expect(history).toContainText('No versions yet')
    await history.getByTestId('doc-history-name').fill('Agreed plan')
    await history.getByTestId('doc-history-save').click()
    await expect(history.getByTestId('doc-version')).toHaveCount(1)
    await expect(history.getByTestId('doc-version')).toContainText('Agreed plan')
    await expect(history.getByTestId('doc-version')).toContainText('4 words')
    await first.keyboard.press('Escape')
    await expect(history).toBeHidden()

    // A colleague rewrites it afterwards.
    const second = await member.newPage()
    await second.goto(path)
    await expect(editorOf(second)).toContainText('The plan as agreed.')
    await editorOf(second).click()
    await second.keyboard.press('Control+End')
    await second.keyboard.type(' Then someone changed it.')
    await expect(editorOf(first)).toContainText('Then someone changed it.')
    await expect(second.getByTestId('doc-status')).toHaveAttribute('data-status', 'saved')

    // The owner puts the saved version back; it asks first.
    await first.getByTestId('doc-history-button').click()
    await history.getByTestId('doc-version-restore').click()
    await expect(history).toContainText('nothing is lost')
    await history.getByTestId('doc-version-confirm').click()

    for (const page of [first, second]) {
      await expect(editorOf(page)).not.toContainText('Then someone changed it.')
      await expect(editorOf(page)).toContainText('The plan as agreed.')
      await expect(page.getByTestId('doc-restored')).toBeVisible()
    }
    await expect(first.getByTestId('doc-restored')).toContainText('You restored an earlier version')
    await expect(first.getByTestId('doc-word-count')).toContainText('4 words')
    await expect(second.getByTestId('doc-restored')).toContainText('restored an earlier version.')
    await first.screenshot({ path: test.info().outputPath('doc-version-history.png') })

    // What was there before the restore is kept as a version of its own, and can be brought back too.
    await expect(history.getByTestId('doc-version')).toHaveCount(2)
    const kept = history.locator('[data-testid="doc-version"][data-kind="rollback"]')
    await expect(kept).toContainText('Before a restore')
    await expect(kept).toContainText('8 words')
    await kept.getByTestId('doc-version-restore').click()
    await kept.getByTestId('doc-version-confirm').click()
    for (const page of [first, second]) {
      await expect(editorOf(page)).toContainText('Then someone changed it.')
    }

    // The colleague sees the same history, and it is still there after a reload.
    await second.reload()
    await expect(editorOf(second)).toContainText('Then someone changed it.')
    await second.getByTestId('doc-history-button').click()
    await expect(second.getByTestId('doc-history').getByTestId('doc-version')).toHaveCount(3)

    await removeDoc(owner.request, organizationId, path)
  })

  // M1.2-A10：评论挂在一段文字上；回复、解决对所有人可见；文字被删掉后线程保留并标记为脱离。
  test('P-2.4 M1.2-A10 comments hang on text, reach the other person, and stay when the text is deleted', async () => {
    const first = await owner.newPage()
    const path = await createDoc(first, `e2e-comments-${Date.now()}`)
    await editorOf(first).click()
    await first.keyboard.type('Be at the pagoda by seven.')
    await first.keyboard.press('Enter')
    await first.keyboard.type('Then walk the lanes.')
    const second = await member.newPage()
    await second.goto(path)
    await expect(editorOf(second)).toContainText('Then walk the lanes.')

    // The owner selects the first line and comments on it.
    await editorOf(first).getByText('Be at the pagoda by seven.').click({ clickCount: 3 })
    await first.getByTestId('doc-bubble-menu').getByRole('button', { name: 'Comment' }).click()
    const panel = first.getByTestId('doc-comments')
    await expect(panel.getByTestId('doc-comment-draft')).toContainText('Be at the pagoda by seven.')
    await panel.getByTestId('doc-comment-input').fill('Is seven early enough?')
    await panel.getByTestId('doc-comment-send').click()
    const thread = panel.getByTestId('doc-comment-thread')
    await expect(thread).toHaveCount(1)
    await expect(thread).toContainText('Is seven early enough?')
    await expect(thread).toHaveAttribute('data-detached', 'false')
    await expect(first.getByTestId('doc-comments-button')).toContainText('1')

    // The other person sees the marked text without reloading, opens the thread from it and replies.
    const marked = editorOf(second).locator('[data-comment-thread]')
    await expect(marked).toHaveText('Be at the pagoda by seven.')
    await expect(second.getByTestId('doc-comments-button')).toContainText('1')
    await marked.click()
    const theirs = second.getByTestId('doc-comments').getByTestId('doc-comment-thread')
    await expect(theirs).toHaveAttribute('data-active', 'true')
    await expect(theirs).toContainText('Is seven early enough?')
    await theirs.getByTestId('doc-comment-input').fill('Sunrise is at 6:50.')
    await theirs.getByTestId('doc-comment-input').press('Enter')
    await expect(thread.getByTestId('doc-comment')).toHaveCount(2)
    await expect(thread).toContainText('Sunrise is at 6:50.')
    await first.screenshot({ path: test.info().outputPath('doc-comments.png') })

    // Resolving takes the highlight off for both; reopening brings it back.
    await thread.getByTestId('doc-comment-resolve').click()
    await expect(panel.getByTestId('doc-comment-thread')).toHaveCount(0)
    await expect(second.getByTestId('doc-comments').getByTestId('doc-comment-thread')).toHaveCount(0)
    await expect(second.getByTestId('doc-comments-button')).not.toContainText('1')
    await panel.getByTestId('doc-comments-resolved').click()
    await panel.getByTestId('doc-comment-resolve').click()
    await panel.getByTestId('doc-comments-open').click()
    await expect(thread).toHaveCount(1)
    await expect(second.getByTestId('doc-comments-button')).toContainText('1')

    // The colleague deletes the commented line: the thread stays, marked as detached, for both.
    await editorOf(second).getByText('Be at the pagoda by seven.').click({ clickCount: 3 })
    await second.keyboard.press('Backspace')
    await expect(editorOf(first)).not.toContainText('Be at the pagoda by seven.')
    await expect(thread).toHaveAttribute('data-detached', 'true')
    await expect(thread.getByTestId('doc-comment-detached')).toBeVisible()
    await expect(thread).toContainText('Is seven early enough?')
    await expect(theirs).toHaveAttribute('data-detached', 'true')

    // The server records it too once the text is saved, so it also shows after a reload.
    await expect(second.getByTestId('doc-status')).toHaveAttribute('data-status', 'saved')
    const comments = `${apiBaseURL}/api/v1/organizations/${organizationId}/docs/${path.split('/').pop()}/comments`
    await expect(async () => {
      const response = await owner.request.get(comments, { headers: { Origin: origin } })
      const body = (await response.json()) as { data: { items: Array<{ detached: boolean }> } }
      expect(body.data.items.map(item => item.detached)).toEqual([true])
    }).toPass({ timeout: 20_000 })

    // Undo brings the text back, and the thread is attached again.
    await second.keyboard.press('Control+z')
    await expect(editorOf(first)).toContainText('Be at the pagoda by seven.')
    await expect(thread).toHaveAttribute('data-detached', 'false')

    // The owner deletes the thread; the mark goes with it.
    await thread.getByTestId('doc-comment-delete').click()
    await thread.getByTestId('doc-comment-delete-confirm').click()
    await expect(panel.getByTestId('doc-comment-thread')).toHaveCount(0)
    await expect(editorOf(second).locator('[data-comment-thread]')).toHaveCount(0)
    await expect(second.getByTestId('doc-comments').getByTestId('doc-comment-thread')).toHaveCount(0)

    await removeDoc(owner.request, organizationId, path)
  })

  // M1.2-A6：导入一份 Markdown，标题、列表、表格、代码块、链接都在，协作者打开看到同样的内容。
  test('C-2.2 M1.2-A6 a Markdown file is imported as a document with its structure', async () => {
    const first = await owner.newPage()
    await first.goto('/studio')
    const name = `e2e-import-${Date.now()}`
    const markdown = [
      '# Kyoto in 3 days',
      'A plan for **late November**, see [the map](https://example.com/map).',
      '- Fushimi Inari\n- Nishiki market',
      '- [x] Book the ryokan\n- [ ] Buy rail passes',
      '| Place | Opens |\n| --- | --- |\n| Kiyomizu-dera | 6:00 |',
      '```ts\nconst days = 3\n```',
      '<script>window.imported = true</script>'
    ].join('\n\n')
    await first
      .getByTestId('studio-import-file')
      .setInputFiles({ name: `${name}.md`, mimeType: 'text/markdown', buffer: Buffer.from(markdown) })
    await expect(first).toHaveURL(/\/studio\/[^/]+$/)
    const path = new URL(first.url()).pathname
    await expect(first.getByTestId('doc-title')).toHaveValue(name)

    for (const page of [first, await member.newPage()]) {
      await page.goto(path)
      const editor = editorOf(page)
      await expect(editor.locator('h1')).toHaveText('Kyoto in 3 days')
      await expect(editor.locator('strong')).toHaveText('late November')
      await expect(editor.locator('a[href="https://example.com/map"]')).toHaveText('the map')
      await expect(editor.locator('ul:not([data-type]) > li')).toHaveText(['Fushimi Inari', 'Nishiki market'])
      await expect(editor.locator('ul[data-type="taskList"] > li')).toHaveCount(2)
      await expect(editor.locator('ul[data-type="taskList"] > li[data-checked="true"]')).toContainText(
        'Book the ryokan'
      )
      await expect(editor.locator('table th')).toHaveText(['Place', 'Opens'])
      await expect(editor.locator('table td')).toHaveText(['Kiyomizu-dera', '6:00'])
      await expect(editor.locator('pre code')).toHaveText('const days = 3')
      expect(await page.evaluate(() => 'imported' in window)).toBe(false)
    }
    await first.screenshot({ path: test.info().outputPath('doc-import.png') })

    // A file of another kind is refused on the spot.
    await first.goto('/studio')
    await first
      .getByTestId('studio-import-file')
      .setInputFiles({ name: 'report.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK') })
    await expect(first.getByTestId('studio-import-problem')).toBeVisible()

    await removeDoc(owner.request, organizationId, path)
  })

  // M1.2-A11：只读成员能看不能改，也不能改共享设置。
  test('P-2.4 M1.2-A11 a viewer reads the document but cannot change it or its sharing', async () => {
    const first = await owner.newPage()
    const path = await createDoc(first, `e2e-viewer-${Date.now()}`)
    await editorOf(first).click()
    await first.keyboard.type('Only the owner wrote this.')

    await first.getByRole('button', { name: 'Share' }).click()
    const dialog = first.getByTestId('doc-share-dialog')
    await dialog.getByRole('combobox', { name: 'Everyone in this workspace' }).click()
    await first.getByRole('option', { name: 'Can view' }).click()
    await expect(dialog.getByRole('combobox', { name: 'Everyone in this workspace' })).toContainText('Can view')
    await dialog.getByRole('button', { name: 'Done' }).click()

    const second = await member.newPage()
    await second.goto(path)
    await expect(editorOf(second)).toContainText('Only the owner wrote this.')
    await expect(second.getByTestId('doc-status')).toContainText('View only')
    await expect(editorOf(second)).toHaveAttribute('contenteditable', 'false')
    await expect(second.getByTestId('doc-title')).toHaveAttribute('readonly', '')

    // The viewer can see who has access but cannot change it.
    await second.getByRole('button', { name: 'Share' }).click()
    await expect(second.getByTestId('doc-share-dialog')).toContainText('Only the owner can change who has access.')
    await expect(second.getByRole('combobox', { name: 'Everyone in this workspace' })).toBeDisabled()
    await second.getByRole('button', { name: 'Done' }).click()

    // The viewer can look at the versions but not save or restore one.
    await second.getByTestId('doc-history-button').click()
    await expect(second.getByTestId('doc-history')).toContainText('Only people who can edit can save or restore one.')
    await expect(second.getByTestId('doc-history-save')).toHaveCount(0)

    await removeDoc(owner.request, organizationId, path)
  })
})
