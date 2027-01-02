import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import type { APIRequestContext, Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

/* eslint-disable playwright/no-skipped-test -- needs a seeded account, the engine, the worker and object storage */

const apiBaseURL = process.env['E2E_API_BASE_URL'] ?? 'http://localhost:8000'
const ownerEmail = process.env['E2E_OWNER_EMAIL']
const ownerPassword = process.env['E2E_OWNER_PASSWORD']

async function signIn(request: APIRequestContext) {
  const response = await request.post(`${apiBaseURL}/api/auth/sign-in/email`, {
    headers: { Origin: new URL(process.env['BASE_URL'] ?? apiBaseURL).origin },
    data: { email: ownerEmail, password: ownerPassword, rememberMe: false }
  })
  expect(response.ok(), `sign in: ${response.status()} ${await response.text()}`).toBe(true)
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(bytes: Buffer): number {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, crc])
}
/** 一张 64×48 的纯色 PNG。每次运行换一种颜色，内容指纹就不会和以前的运行撞上。 */
function solidPng(red: number, green: number, blue: number): Buffer {
  const width = 64
  const height = 48
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([red, green, blue]))])
  const pixels = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/** 一段静音的 16 位单声道 WAV；头部之后全是 0，可以做得很大而不占仓库空间。 */
function silentWav(bytes: number, sampleRate = 8000): Buffer {
  const data = bytes - 44
  const wav = Buffer.alloc(bytes)
  wav.write('RIFF', 0, 'ascii')
  wav.writeUInt32LE(36 + data, 4)
  wav.write('WAVEfmt ', 8, 'ascii')
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(sampleRate, 24)
  wav.writeUInt32LE(sampleRate * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36, 'ascii')
  wav.writeUInt32LE(data, 40)
  return wav
}

interface DroppedFile {
  name: string
  type: string
  base64: string
}

/** 像用户从桌面拖进来一样，把一批文件放到产品区域上。 */
async function drop(page: Page, files: DroppedFile[]) {
  await page.getByRole('heading', { level: 1, name: 'Library' }).evaluate((target, dropped) => {
    const transfer = new DataTransfer()
    for (const file of dropped) {
      const bytes = Uint8Array.from(atob(file.base64), character => character.charCodeAt(0))
      transfer.items.add(new File([bytes], file.name, { type: file.type }))
    }
    for (const type of ['dragenter', 'dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }))
    }
  }, files)
}

/** 把搜索到的资产全部彻底删除，测试之间互不留下数据。 */
async function purge(page: Page, query: string, count: number) {
  const bar = page.getByRole('toolbar', { name: 'Selection actions' })
  await page.getByRole('searchbox', { name: 'Search by name' }).fill(query)
  await expect(page.getByRole('article')).toHaveCount(count)
  await page.getByRole('article').first().getByRole('checkbox').click()
  if (count > 1) await bar.getByRole('button', { name: 'Select all' }).click()
  await bar.getByRole('button', { name: 'Move to trash' }).click()
  await expect(page.getByRole('article')).toHaveCount(0)
  await page.getByRole('button', { name: 'Trash', exact: true }).click()
  await expect(page.getByRole('article')).toHaveCount(count)
  await page.getByRole('article').first().getByRole('checkbox').click()
  if (count > 1) await bar.getByRole('button', { name: 'Select all' }).click()
  await bar.getByRole('button', { name: 'Delete forever' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete forever' }).click()
  await expect(page.getByRole('article')).toHaveCount(0)
  await page.getByRole('button', { name: 'Trash', exact: true }).click()
}

const card = (page: Page, title: string) =>
  page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) })

const viewportOf = (page: Page) => page.viewportSize() ?? { width: 1280, height: 720 }

async function upload(page: Page, name: string, buffer: Buffer) {
  await page.getByTestId('product-upload-input').setInputFiles({ name, mimeType: 'image/png', buffer })
}

test.describe('@m1.1 library', () => {
  test.skip(!ownerEmail || !ownerPassword, 'E2E owner credentials are required')

  // M1.1-A2/A3/A4/A5/A8/A9：查重、缩略图、筛选、批量归类、保存视图、详情、回收站，一条完整的整理流程。
  test('uploads, spots the duplicate, organizes in batches, saves a view and uses the trash', async ({ page }) => {
    test.slow()
    const run = Date.now()
    const first = `lib-${run}-a`
    const copy = `lib-${run}-b`
    const project = `Project ${run}`
    const tag = `tag-${run}`
    const view = `View ${run}`
    const png = solidPng(run % 256, Math.floor(run / 256) % 256, Math.floor(run / 65536) % 256)

    await signIn(page.request)
    await page.goto('/library')
    await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible()

    // 第一份：入库后有缩略图，没有重复标记。
    await upload(page, `${first}.png`, png)
    await expect(card(page, first)).toHaveAttribute('data-status', 'ready', { timeout: 20_000 })
    const thumbnail = card(page, first).locator('img')
    await expect(thumbnail).toBeVisible({ timeout: 10_000 })
    await expect
      .poll(() => thumbnail.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0))
      .toBe(true)
    await expect(card(page, first).getByText('Duplicate')).toBeHidden()

    // 同一文件换个名字再传一次：第二份被标为重复。
    await upload(page, `${copy}.png`, png)
    await expect(card(page, copy)).toHaveAttribute('data-status', 'ready', { timeout: 20_000 })
    await expect(card(page, copy).getByText('Duplicate')).toBeVisible()

    // 建一个项目和一个标签。
    await page.getByRole('button', { name: 'Project', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Manage projects and tags' }).click()
    const manage = page.getByRole('dialog', { name: 'Projects and tags' })
    await manage.getByRole('textbox', { name: 'New project name' }).fill(project)
    await manage.getByRole('textbox', { name: 'New project name' }).press('Enter')
    await expect(manage.getByText(project, { exact: true })).toBeVisible()
    await manage.getByRole('textbox', { name: 'New tag name' }).fill(tag)
    await manage.getByRole('textbox', { name: 'New tag name' }).press('Enter')
    await expect(manage.getByText(tag, { exact: true })).toBeVisible()
    // 重名被拒绝并说明原因。
    await manage.getByRole('textbox', { name: 'New tag name' }).fill(tag)
    await manage.getByRole('textbox', { name: 'New tag name' }).press('Enter')
    await expect(manage.getByRole('alert')).toHaveText('That name is already in use.')
    await manage.getByRole('button', { name: 'Done' }).click()

    // 搜索出这两份，Shift 连选，批量移入项目并打标签。
    await page.getByRole('searchbox', { name: 'Search by name' }).fill(`lib-${run}`)
    await expect(page.getByRole('article')).toHaveCount(2)
    await page.getByRole('article').first().getByRole('checkbox').click()
    await page
      .getByRole('article')
      .last()
      .getByRole('checkbox')
      .click({ modifiers: ['Shift'] })
    const bar = page.getByRole('toolbar', { name: 'Selection actions' })
    await expect(bar.getByRole('status')).toHaveText('2 selected')
    await bar.getByRole('button', { name: 'Move', exact: true }).click()
    await page.getByRole('menuitem', { name: project }).click()
    await expect(page.getByText('Moved 2 items')).toBeVisible()
    await bar.getByRole('button', { name: 'Add tag' }).click()
    await page.getByRole('menuitem', { name: tag }).click()
    await expect(page.getByText('Tagged 2 items')).toBeVisible()
    await bar.getByRole('button', { name: 'Clear selection' }).click()
    await expect(bar).toBeHidden()

    // 按项目和标签筛选，存成视图；清除后一键回到这个视图。
    await page.getByRole('searchbox', { name: 'Search by name' }).fill('')
    await page.getByRole('button', { name: 'Project', exact: true }).click()
    await page.getByRole('menuitemradio', { name: project }).click()
    await page.getByRole('button', { name: 'Tags' }).click()
    await page.getByRole('menuitemcheckbox', { name: tag }).click()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('article')).toHaveCount(2)
    await page.getByRole('button', { name: 'Save view' }).click()
    await page.getByRole('textbox', { name: 'View name' }).fill(view)
    await page.getByRole('textbox', { name: 'View name' }).press('Enter')
    const savedView = page.getByRole('button', { name: view, exact: true })
    await expect(savedView).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(savedView).toHaveAttribute('aria-pressed', 'false')
    await savedView.click()
    await expect(page.getByRole('article')).toHaveCount(2)

    // 列表布局里同样能看到这两份，并显示所属项目。
    await page.getByRole('button', { name: 'List', exact: true }).click()
    await expect(page.getByTestId('library-list').getByRole('article')).toHaveCount(2)
    await expect(page.getByTestId('library-list').getByText(project).first()).toBeVisible()
    await page.getByRole('button', { name: 'Grid', exact: true }).click()

    // 详情：预览原图、改名、从重复提示跳到第一份、下载原始文件。
    await card(page, copy)
      .getByRole('button', { name: `Open ${copy}` })
      .click()
    const detail = page.getByTestId('asset-detail')
    const preview = detail.getByTestId('asset-preview')
    await expect(preview).toBeVisible()
    await expect
      .poll(() => preview.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth))
      .toBe(64)
    // 查看器（D-074）：资产在舞台中间。窗口变矮时它跟着缩小，但始终完整留在窗口里，不会被压扁到看不见。
    const viewport = viewportOf(page)
    await page.setViewportSize({ width: viewport.width, height: 360 })
    await expect
      .poll(() =>
        preview.evaluate(image => {
          const box = image.getBoundingClientRect()
          return box.height >= 150 && box.top >= 0 && box.bottom <= window.innerHeight
        })
      )
      .toBe(true)
    await page.setViewportSize(viewport)
    // 这个视图里有两份：能翻到另一份再翻回来；F 全屏只看资产，Esc 先退出全屏，查看器还开着。
    const position = detail.getByTestId('asset-position')
    await expect(position).toHaveText(/^[12] of 2$/)
    const atStart = (await position.textContent()) === '1 of 2'
    await page.keyboard.press(atStart ? 'ArrowRight' : 'ArrowLeft')
    await expect(position).toHaveText(atStart ? '2 of 2' : '1 of 2')
    await expect(detail.getByRole('heading', { name: first })).toBeVisible()
    await detail.getByRole('button', { name: atStart ? 'Previous asset' : 'Next asset' }).click()
    await expect(detail.getByRole('heading', { name: copy })).toBeVisible()
    await page.keyboard.press('f')
    await expect(detail).toHaveAttribute('data-fullscreen', 'true')
    await expect(detail.getByTestId('asset-info')).toHaveCount(0)
    await expect(preview).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(detail).toHaveAttribute('data-fullscreen', 'false')
    await expect(detail.getByTestId('asset-info')).toBeVisible()
    await expect(detail.getByText('This file is already in your library.')).toBeVisible()
    const renamed = `${copy}-renamed`
    await detail.getByRole('textbox').first().fill(renamed)
    await detail.getByRole('textbox').first().press('Enter')
    await expect(detail.getByRole('heading', { name: renamed })).toBeVisible()
    const download = page.waitForEvent('download')
    await detail.getByRole('button', { name: 'Download Original' }).click()
    expect((await download).suggestedFilename()).toBe(`${copy}.png`)
    await detail.getByRole('button', { name: 'Show the first copy' }).click()
    await expect(detail.getByRole('heading', { name: first })).toBeVisible()
    await expect(detail.getByText('This file is already in your library.')).toBeHidden()

    // 移入回收站：离开资产库，出现在回收站，可以恢复。
    await detail.getByRole('button', { name: 'Move to trash' }).click()
    await expect(detail).toBeHidden()
    await expect(card(page, first)).toHaveCount(0)
    await page.getByRole('button', { name: 'Trash', exact: true }).click()
    await expect(page.getByText('Items in the trash are deleted for good after 30 days.')).toBeVisible()
    await page.getByRole('searchbox', { name: 'Search by name' }).fill(first)
    await card(page, first).getByRole('checkbox').click()
    await bar.getByRole('button', { name: 'Restore' }).click()
    await expect(page.getByText('Restored 1 item')).toBeVisible()
    await expect(card(page, first)).toHaveCount(0)
    await page.getByRole('button', { name: 'Trash', exact: true }).click()
    await expect(card(page, first)).toBeVisible()

    // 收尾：把这次运行的两份彻底删除，并删掉视图。删除前需要确认。
    await page.getByRole('searchbox', { name: 'Search by name' }).fill(`lib-${run}`)
    await expect(page.getByRole('article')).toHaveCount(2)
    // 焦点在搜索框里时 ⌘A 选的是文字；点一下页面标题再全选资产。
    await page.getByRole('heading', { level: 1, name: 'Library' }).click()
    await page.keyboard.press('ControlOrMeta+a')
    await expect(bar.getByRole('status')).toHaveText('2 selected')
    await bar.getByRole('button', { name: 'Move to trash' }).click()
    await expect(page.getByRole('article')).toHaveCount(0)
    await page.getByRole('button', { name: 'Trash', exact: true }).click()
    await expect(page.getByRole('article')).toHaveCount(2)
    await page.getByRole('article').first().getByRole('checkbox').click()
    await bar.getByRole('button', { name: 'Select all' }).click()
    await bar.getByRole('button', { name: 'Delete forever' }).click()
    const confirm = page.getByRole('alertdialog', { name: 'Delete 2 items forever?' })
    await confirm.getByRole('button', { name: 'Delete forever' }).click()
    await expect(page.getByText('Deleted 2 items forever')).toBeVisible()
    await expect(page.getByRole('article')).toHaveCount(0)
    await page.getByRole('button', { name: 'Trash', exact: true }).click()
    await page.getByRole('button', { name: `Delete view ${view}` }).click()
    await expect(savedView).toHaveCount(0)
    await page.screenshot({ path: test.info().outputPath('library-organized.png') })
  })

  // M1.1-A5/D8：⌘K 与资产库搜索走搜索索引，词序不限、每个词可以只打开头；选中结果直接打开详情。
  test('finds an asset from anywhere with the command palette, by words in any order', async ({ page }) => {
    test.slow()
    const run = Date.now()
    const title = `srch-${run}-harbor`
    const png = solidPng((run + 7) % 256, Math.floor(run / 256) % 256, Math.floor(run / 65536) % 256)

    await signIn(page.request)
    await page.goto('/library')
    await upload(page, `${title}.png`, png)
    await expect(card(page, title)).toHaveAttribute('data-status', 'ready', { timeout: 20_000 })

    // 从别的页面打开面板。标题里没有「harbor srch」这个连续片段，只有搜索索引能按乱序的词找到它；
    // 索引比入库晚几秒，所以反复输入直到结果出现。
    await page.goto('/home')
    await page.getByRole('button', { name: /Search or jump to/ }).click()
    const palette = page.getByRole('dialog', { name: 'Search' })
    const input = palette.getByPlaceholder('Search assets, projects, tags…')
    const result = palette.getByRole('option', { name: title })
    await expect(async () => {
      await input.fill('')
      await input.fill(`harb srch ${run}`)
      await expect(result).toBeVisible({ timeout: 2000 })
    }).toPass({ timeout: 30_000 })
    await result.click()
    await expect(page).toHaveURL(/\/library$/)
    const detail = page.getByTestId('asset-detail')
    await expect(detail.getByRole('heading', { name: title })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(detail).toBeHidden()

    // 快捷键同样能打开面板；「在资产库中搜索」把这些词变成资产库的筛选。
    await page.keyboard.press('ControlOrMeta+k')
    await input.fill(`harbor ${run}`)
    await palette.getByRole('option', { name: /Search the Library for/ }).click()
    await expect(page.getByRole('searchbox', { name: 'Search by name' })).toHaveValue(`harbor ${run}`)
    await expect(page.getByRole('article')).toHaveCount(1)
    await expect(card(page, title)).toBeVisible()

    // 面板也能跳转页面。
    await page.keyboard.press('ControlOrMeta+k')
    await input.fill('publ')
    await palette.getByRole('option', { name: 'Publish' }).click()
    await expect(page).toHaveURL(/\/publish$/)

    // 收尾：彻底删除这次上传的资产。
    await page.goto('/library')
    await page.getByRole('searchbox', { name: 'Search by name' }).fill(title)
    await card(page, title).getByRole('checkbox').click()
    const bar = page.getByRole('toolbar', { name: 'Selection actions' })
    await bar.getByRole('button', { name: 'Move to trash' }).click()
    await expect(page.getByRole('article')).toHaveCount(0)
    await page.getByRole('button', { name: 'Trash', exact: true }).click()
    await page.getByRole('searchbox', { name: 'Search by name' }).fill(title)
    await card(page, title).getByRole('checkbox').click()
    await bar.getByRole('button', { name: 'Delete forever' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete forever' }).click()
    await expect(page.getByRole('article')).toHaveCount(0)
  })

  // M1.1-A1/D6：一次拖入 20 个混合类型文件，入库前选好项目和标签，全部带着它们入库；不支持的文件被挡在外面。
  test('drops twenty mixed files at once into a chosen project with a tag', async ({ page }) => {
    test.slow()
    const run = Date.now()
    const prefix = `mix-${run}`
    const project = `Batch ${run}`
    const tag = `batch-${run}`
    const files: DroppedFile[] = [
      ...Array.from({ length: 13 }, (_, index) => ({
        name: `${prefix}-image-${index}.png`,
        type: 'image/png',
        base64: solidPng((run + index * 17) % 256, (index * 29) % 256, Math.floor(run / 256) % 256).toString('base64')
      })),
      ...Array.from({ length: 3 }, (_, index) => ({
        name: `${prefix}-audio-${index}.wav`,
        type: 'audio/wav',
        base64: silentWav(8044 + index * 2000).toString('base64')
      })),
      // 浏览器对 .md 给不出类型，界面要按扩展名补上。
      ...Array.from({ length: 2 }, (_, index) => ({
        name: `${prefix}-note-${index}.md`,
        type: '',
        base64: Buffer.from(`# Note ${run} ${index}\n\nBody.\n`).toString('base64')
      })),
      ...Array.from({ length: 2 }, (_, index) => ({
        name: `${prefix}-text-${index}.txt`,
        type: 'text/plain',
        base64: Buffer.from(`Text ${run} ${index}\n`).toString('base64')
      })),
      { name: `${prefix}-setup.exe`, type: 'application/x-msdownload', base64: Buffer.from('MZ').toString('base64') }
    ]

    await signIn(page.request)
    await page.goto('/library')
    await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible()
    await page.getByRole('button', { name: 'Project', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Manage projects and tags' }).click()
    const manage = page.getByRole('dialog', { name: 'Projects and tags' })
    await manage.getByRole('textbox', { name: 'New project name' }).fill(project)
    await manage.getByRole('textbox', { name: 'New project name' }).press('Enter')
    await expect(manage.getByText(project, { exact: true })).toBeVisible()
    await manage.getByRole('textbox', { name: 'New tag name' }).fill(tag)
    await manage.getByRole('textbox', { name: 'New tag name' }).press('Enter')
    await expect(manage.getByText(tag, { exact: true })).toBeVisible()
    await manage.getByRole('button', { name: 'Done' }).click()

    await drop(page, files)
    const dialog = page.getByTestId('upload-dialog')
    await expect(dialog.getByRole('heading', { name: 'Add 20 files' })).toBeVisible()
    await expect(dialog.getByRole('alert')).toHaveText("1 file can't be added: unsupported type or too large.")
    await dialog.getByRole('combobox', { name: 'Project' }).click()
    await page.getByRole('option', { name: project }).click()
    await dialog.getByRole('button', { name: tag }).click()
    await page.screenshot({ path: test.info().outputPath('upload-dialog.png') })
    await dialog.getByRole('button', { name: 'Upload 20 files' }).click()
    await expect(dialog).toBeHidden()

    // 20 个都入库并处理完成，而且已经在选定的项目里、带着选定的标签。
    await page.getByRole('searchbox', { name: 'Search by name' }).fill(prefix)
    await page.getByRole('button', { name: 'Project', exact: true }).click()
    await page.getByRole('menuitemradio', { name: project }).click()
    await page.getByRole('button', { name: 'Tags' }).click()
    await page.getByRole('menuitemcheckbox', { name: tag }).click()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('article')).toHaveCount(20, { timeout: 60_000 })
    await expect(page.locator('article[data-status="ready"]')).toHaveCount(20, { timeout: 90_000 })
    await expect(page.getByRole('region', { name: 'Activity' })).toBeHidden()
    for (const type of ['Images', 'Audio', 'Docs'] as const) {
      await page.getByRole('button', { name: type, exact: true }).click()
    }
    await expect(page.getByRole('article')).toHaveCount(20)
    await page.getByRole('button', { name: 'Audio', exact: true }).click()
    await page.getByRole('button', { name: 'Docs', exact: true }).click()
    await expect(page.getByRole('article')).toHaveCount(13)
    await page.getByRole('button', { name: 'All', exact: true }).click()

    await purge(page, prefix, 20)
  })

  // M1.1-A2：大文件传到一半断网，界面显示暂停；网络恢复后自动续传完成，已传完的分片不重传。
  // 验收写的是 2 GB、断网 30 秒；这里用 44 MB（6 个分片）和几秒钟走同一条路径，见决策 D-015。
  test('resumes a large upload after the network drops, without sending finished parts again', async ({
    page,
    context
  }) => {
    test.slow()
    const run = Date.now()
    const title = `resume-${run}`
    const path = test.info().outputPath(`${title}.wav`)
    const wav = silentWav(44 * 1024 * 1024)
    // 写入本次运行的时间，让内容指纹和以前的运行不同。
    wav.writeDoubleLE(run, 44)
    writeFileSync(path, wav)

    await signIn(page.request)
    await page.goto('/library')
    await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible()

    const sent = new Map<number, number>()
    const finishedBeforeDrop = new Set<number>()
    let dropped = false
    page.on('response', response => {
      const part = Number(new URL(response.url()).searchParams.get('partNumber'))
      if (part && response.request().method() === 'PUT' && response.ok() && !dropped) finishedBeforeDrop.add(part)
    })
    await page.route(/[?&]partNumber=\d+/, async route => {
      if (route.request().method() !== 'PUT') return route.continue()
      const part = Number(new URL(route.request().url()).searchParams.get('partNumber'))
      // 第 4 个分片要发出时，前面至少已有一个传完：这时断网。
      if (part === 4 && !dropped) {
        dropped = true
        await context.setOffline(true)
        return route.abort('internetdisconnected')
      }
      sent.set(part, (sent.get(part) ?? 0) + 1)
      return route.continue()
    })

    await page.getByTestId('product-upload-input').setInputFiles(path)
    const tray = page.getByRole('region', { name: 'Activity' })
    await expect(tray.getByText(`Paused, will resume ${title}.wav`)).toBeVisible({ timeout: 30_000 })
    expect(finishedBeforeDrop.size).toBeGreaterThan(0)
    const before = [...finishedBeforeDrop]
    await page.screenshot({ path: test.info().outputPath('upload-paused.png') })
    // 断网期间不重试、不报失败，一直等着。
    const offlineUntil = Date.now() + 4000
    await expect(async () => {
      await expect(tray.getByText(`Paused, will resume ${title}.wav`)).toBeVisible()
      await expect(tray.getByRole('alert')).toHaveCount(0)
      expect(Date.now()).toBeGreaterThan(offlineUntil)
    }).toPass({ timeout: 15_000 })

    await context.setOffline(false)
    await expect(tray).toBeHidden({ timeout: 60_000 })
    await page.getByRole('searchbox', { name: 'Search by name' }).fill(title)
    await expect(card(page, title)).toHaveAttribute('data-status', 'ready', { timeout: 60_000 })
    // 断网前传完的分片各只发过一次；6 个分片最终都传到了。
    expect(before.map(part => sent.get(part))).toEqual(before.map(() => 1))
    expect([...sent.keys()].sort()).toEqual([1, 2, 3, 4, 5, 6])

    await purge(page, title, 1)
  })

  // M1.1-A4/D5：浏览器播不了的视频入库后，后台转出一个各端都能播、能拖动的预览版本，详情自动换用它。
  test('gets a playable preview for a video the browser cannot play, and serves it in ranges', async ({ page }) => {
    test.slow()
    const run = Date.now()
    const title = `clip-${run}`
    const path = test.info().outputPath(`${title}.mkv`)
    // MPEG-4 Part 2 装在 Matroska 里：没有浏览器能直接播放。画面里烧进本次运行的编号，内容指纹每次不同。
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=1920x1080:rate=10,drawbox=x=0:y=0:w=${(run % 1000) + 8}:h=8:color=white:t=fill`,
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440',
      '-t',
      '3',
      '-c:v',
      'mpeg4',
      '-c:a',
      'pcm_s16le',
      path
    ])

    await signIn(page.request)
    await page.goto('/library')
    await page.getByTestId('product-upload-input').setInputFiles({
      name: `${title}.mkv`,
      mimeType: 'video/x-matroska',
      buffer: readFileSync(path)
    })
    await expect(card(page, title)).toHaveAttribute('data-status', 'ready', { timeout: 30_000 })
    // 入库即有封面，不用等预览版本。
    await expect(card(page, title).locator('img')).toBeVisible({ timeout: 10_000 })

    // 打开详情：原始文件播不了，界面等预览版本出现后自动换用。
    interface Detail {
      id: string
      versions: Array<{ id: string; mime: string; params: { role?: string } | null }>
    }
    const previewOf = (asset: Detail | undefined) => asset?.versions.find(version => version.params?.role === 'preview')
    const withPreview = page.waitForResponse(
      async response => {
        if (!/\/assets\/[^/]+$/.test(new URL(response.url()).pathname) || !response.ok()) return false
        const body = (await response.json().catch(() => null)) as { data?: Detail } | null
        return previewOf(body?.data) !== undefined
      },
      { timeout: 90_000 }
    )
    await card(page, title)
      .getByRole('button', { name: `Open ${title}` })
      .click()
    const detail = page.getByTestId('asset-detail')
    await expect(detail.getByRole('heading', { name: title })).toBeVisible()
    const response = await withPreview
    const asset = ((await response.json()) as { data: Detail }).data
    const preview = previewOf(asset)
    expect(preview?.mime).toBe('video/mp4')

    // 界面换用了预览版本：1080p 的原片变成 720p，可以直接跳到任意时间点。
    const video = detail.locator('video[data-testid="asset-preview"][data-version="preview"]')
    await expect(video).toBeVisible({ timeout: 30_000 })
    const seek = await video.evaluate(async (element: HTMLVideoElement) => {
      const once = (name: string) => new Promise(resolve => element.addEventListener(name, resolve, { once: true }))
      if (element.readyState < 1) await Promise.race([once('loadedmetadata'), once('error')])
      if (!element.error) {
        const seeked = Promise.race([once('seeked'), once('error')])
        element.currentTime = 2
        await seeked
      }
      return {
        error: element.error?.code ?? null,
        width: element.videoWidth,
        height: element.videoHeight,
        duration: Math.round(element.duration),
        time: Math.round(element.currentTime)
      }
    })
    expect(seek).toEqual({ error: null, width: 1280, height: 720, duration: 3, time: 2 })
    await expect(detail.getByRole('status')).toHaveCount(0)
    // 预览版本不出现在文件列表里，只有原始文件可以下载。
    await expect(detail.getByRole('button', { name: /^Download / })).toHaveCount(1)

    // 预览文件支持按范围读取，而且索引在文件开头：这两点让播放器不用下完整个文件就能拖动。
    const link = await page.request.get(`${response.url()}/versions/${preview?.id}/download`, {
      params: { disposition: 'inline' }
    })
    expect(link.ok()).toBe(true)
    const { url } = ((await link.json()) as { data: { url: string } }).data
    const head = await page.request.get(url, { headers: { Range: 'bytes=0-4095' } })
    expect(head.status()).toBe(206)
    expect(head.headers()['content-type']).toBe('video/mp4')
    expect(head.headers()['content-range']).toMatch(/^bytes 0-4095\/\d+$/)
    const start = await head.body()
    expect(start.indexOf('ftyp')).toBe(4)
    expect(start.indexOf('moov')).toBeGreaterThan(0)
    const total = Number(head.headers()['content-range']?.split('/')[1])
    const middle = await page.request.get(url, {
      headers: { Range: `bytes=${Math.floor(total / 2)}-${Math.floor(total / 2) + 99}` }
    })
    expect(middle.status()).toBe(206)
    expect((await middle.body()).length).toBe(100)

    await page.keyboard.press('Escape')
    await purge(page, title, 1)
  })

  // M1.1-A9 / P-7.2：处理失败的任务在 Activity 里看得到原因，可以重试。
  test('shows why processing failed in Activity and runs the job again on retry', async ({ page }) => {
    const run = Date.now()
    const title = `broken-${run}`
    await signIn(page.request)
    await page.goto('/library')
    // 名字和类型都说是视频，内容却不是：处理到一半才会发现。
    await page.getByTestId('product-upload-input').setInputFiles({
      name: `${title}.mp4`,
      mimeType: 'video/mp4',
      buffer: Buffer.from(`not a video ${run} `.repeat(200))
    })
    await expect(card(page, title)).toHaveAttribute('data-status', 'failed', { timeout: 30_000 })

    await page.getByRole('button', { name: 'Activity' }).click()
    const row = page.getByRole('list', { name: 'Activity' }).getByRole('listitem').filter({ hasText: title })
    await expect(row).toHaveAttribute('data-status', 'failed', { timeout: 10_000 })
    await expect(row.getByRole('alert')).toHaveText("The file is damaged or isn't a format Postfly can read.")
    await expect(row).toContainText('Reading file details · Failed')

    // 重试：同一个任务重新排队，worker 再跑一次；文件没变，所以再次失败，尝试次数加一。
    const retried = page.waitForResponse(
      response =>
        /\/jobs\/[^/]+\/retry$/.test(new URL(response.url()).pathname) && response.request().method() === 'POST'
    )
    await row.getByRole('button', { name: 'Retry' }).click()
    const response = await retried
    expect(response.status()).toBe(200)
    const job = ((await response.json()) as { data: { id: string; status: string; attempts: number } }).data
    expect(job).toMatchObject({ status: 'queued', attempts: 1 })
    const jobUrl = response.url().replace(/\/retry$/, '')
    await expect(async () => {
      const current = ((await (await page.request.get(jobUrl)).json()) as { data: typeof job }).data
      expect(current).toMatchObject({ id: job.id, status: 'failed', attempts: 2 })
    }).toPass({ timeout: 30_000 })
    await expect(row).toHaveAttribute('data-status', 'failed', { timeout: 10_000 })
    await expect(row.getByRole('button', { name: 'Retry' })).toBeVisible()

    await page.keyboard.press('Escape')
    await purge(page, title, 1)
  })

  // M1.1-A5 / P-4.1：「视频 + 最近 7 天 + 某项目 + 某标签」四个条件一起生效；去掉任何一个，被它挡住的那一份就回来；
  // 存成智能视图后刷新页面还在，点一下回到同样的条件和结果。
  test('@m1.1 P-4.1 combines type, date, project and tag filters, widens when one is removed, and keeps the saved view after a reload', async ({
    page
  }) => {
    test.slow()
    const run = Date.now()
    const prefix = `combo-${run}`
    const target = `${prefix}-target`
    const wrongType = `${prefix}-image`
    const wrongProject = `${prefix}-loose`
    const wrongTag = `${prefix}-plain`
    const project = `Combo project ${run}`
    const tag = `combo-tag-${run}`
    const view = `Combo view ${run}`
    // 三段很短的 H.264 视频，画面里的白条宽度各不相同，内容指纹互不相同、每次运行也不同。
    const clip = (name: string, mark: number): Buffer => {
      const path = test.info().outputPath(`${name}.mp4`)
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        `testsrc2=size=320x240:rate=10,drawbox=x=0:y=0:w=${(run % 200) + 8 + mark}:h=8:color=white:t=fill`,
        '-t',
        '1',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        path
      ])
      return readFileSync(path)
    }
    const search = page.getByRole('searchbox', { name: 'Search by name' })
    const bar = page.getByRole('toolbar', { name: 'Selection actions' })
    const types = page.getByRole('group', { name: 'Type' })
    const articles = page.getByRole('article')
    /** 只选中搜索到的这一份。 */
    const only = async (title: string) => {
      await search.fill(title)
      await expect(articles).toHaveCount(1)
      await card(page, title).getByRole('checkbox').click()
      await expect(bar.getByRole('status')).toHaveText('1 selected')
    }

    await signIn(page.request)
    await page.goto('/library')
    await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible()

    await page.getByTestId('product-upload-input').setInputFiles([
      { name: `${target}.mp4`, mimeType: 'video/mp4', buffer: clip(target, 0) },
      { name: `${wrongProject}.mp4`, mimeType: 'video/mp4', buffer: clip(wrongProject, 40) },
      { name: `${wrongTag}.mp4`, mimeType: 'video/mp4', buffer: clip(wrongTag, 80) },
      {
        name: `${wrongType}.png`,
        mimeType: 'image/png',
        buffer: solidPng(Math.floor(run / 3) % 256, Math.floor(run / 211) % 256, Math.floor(run / 4099) % 256)
      }
    ])
    // 一次选多个文件会先问放到哪里；这里不选项目，直接上传。
    await page.getByRole('button', { name: 'Upload 4 files' }).click()
    for (const title of [target, wrongProject, wrongTag, wrongType]) {
      await expect(card(page, title)).toHaveAttribute('data-status', 'ready', { timeout: 40_000 })
    }

    await page.getByRole('button', { name: 'Project', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Manage projects and tags' }).click()
    const manage = page.getByRole('dialog', { name: 'Projects and tags' })
    await manage.getByRole('textbox', { name: 'New project name' }).fill(project)
    await manage.getByRole('textbox', { name: 'New project name' }).press('Enter')
    await expect(manage.getByText(project, { exact: true })).toBeVisible()
    await manage.getByRole('textbox', { name: 'New tag name' }).fill(tag)
    await manage.getByRole('textbox', { name: 'New tag name' }).press('Enter')
    await expect(manage.getByText(tag, { exact: true })).toBeVisible()
    await manage.getByRole('button', { name: 'Done' }).click()

    // 四份都放进项目并打上标签，再让两份各缺一样：一份移出项目，一份去掉标签。
    await search.fill(prefix)
    await expect(articles).toHaveCount(4)
    await articles.first().getByRole('checkbox').click()
    await bar.getByRole('button', { name: 'Select all' }).click()
    await expect(bar.getByRole('status')).toHaveText('4 selected')
    await bar.getByRole('button', { name: 'Move', exact: true }).click()
    await page.getByRole('menuitem', { name: project }).click()
    await expect(page.getByText('Moved 4 items')).toBeVisible()
    await bar.getByRole('button', { name: 'Add tag' }).click()
    await page.getByRole('menuitem', { name: tag }).click()
    await expect(page.getByText('Tagged 4 items')).toBeVisible()
    await bar.getByRole('button', { name: 'Clear selection' }).click()
    await only(wrongProject)
    await bar.getByRole('button', { name: 'Move', exact: true }).click()
    await page.getByRole('menuitem', { name: 'No project' }).click()
    await expect(page.getByText('Moved 1 item')).toBeVisible()
    await bar.getByRole('button', { name: 'Clear selection' }).click()
    await only(wrongTag)
    await bar.getByRole('button', { name: 'Remove tag' }).click()
    await page.getByRole('menuitem', { name: tag }).click()
    await expect(page.getByText('Removed the tag from 1 item')).toBeVisible()
    await bar.getByRole('button', { name: 'Clear selection' }).click()
    await search.fill('')

    // 四个条件依次加上。「最近 7 天」发给服务端的起点确实是七天前（按整点取，所以留一小时余量）。
    await types.getByRole('button', { name: 'Video' }).click()
    await page.getByRole('button', { name: 'Project', exact: true }).click()
    await page.getByRole('menuitemradio', { name: project }).click()
    await page.getByRole('button', { name: 'Tags', exact: true }).click()
    await page.getByRole('menuitemcheckbox', { name: tag }).click()
    await page.keyboard.press('Escape')
    const dated = page.waitForRequest(request => new URL(request.url()).searchParams.has('createdFrom'))
    await page.getByRole('button', { name: 'Date added' }).click()
    await page.getByRole('menuitemradio', { name: 'Last 7 days' }).click()
    const from = new URL((await dated).url()).searchParams.get('createdFrom')
    const age = Date.now() - new Date(String(from)).getTime()
    const day = 24 * 60 * 60 * 1000
    expect(age).toBeGreaterThanOrEqual(7 * day - 60_000)
    expect(age).toBeLessThanOrEqual(7 * day + 60 * 60 * 1000 + 60_000)
    await expect(articles).toHaveCount(1)
    await expect(card(page, target)).toBeVisible()

    // 去掉「视频」：同项目同标签的图片回来；再加上又只剩一份。
    await types.getByRole('button', { name: 'Video' }).click()
    await expect(articles).toHaveCount(2)
    await expect(card(page, wrongType)).toBeVisible()
    await types.getByRole('button', { name: 'Video' }).click()
    await expect(articles).toHaveCount(1)

    // 去掉项目：不在项目里的那段视频回来。
    await page.getByRole('button', { name: 'Project', exact: true }).click()
    await page.getByRole('menuitemradio', { name: 'Any project' }).click()
    await expect(articles).toHaveCount(2)
    await expect(card(page, wrongProject)).toBeVisible()
    await page.getByRole('button', { name: 'Project', exact: true }).click()
    await page.getByRole('menuitemradio', { name: project }).click()
    await expect(articles).toHaveCount(1)

    // 去掉标签：没有标签的那段视频回来。
    await page.getByRole('button', { name: 'Tags', exact: true }).click()
    await page.getByRole('menuitemcheckbox', { name: tag }).click()
    await page.keyboard.press('Escape')
    await expect(articles).toHaveCount(2)
    await expect(card(page, wrongTag)).toBeVisible()
    await page.getByRole('button', { name: 'Tags', exact: true }).click()
    await page.getByRole('menuitemcheckbox', { name: tag }).click()
    await page.keyboard.press('Escape')
    await expect(articles).toHaveCount(1)
    await expect(card(page, target)).toBeVisible()

    // 存成智能视图，刷新页面：视图还在，点开后四个条件和结果都回来。
    await page.getByRole('button', { name: 'Save view' }).click()
    await page.getByRole('textbox', { name: 'View name' }).fill(view)
    await page.getByRole('textbox', { name: 'View name' }).press('Enter')
    const savedView = page.getByRole('button', { name: view, exact: true })
    await expect(savedView).toHaveAttribute('aria-pressed', 'true')
    await page.reload()
    await expect(savedView).toBeVisible()
    await savedView.click()
    await expect(savedView).toHaveAttribute('aria-pressed', 'true')
    await expect(types.getByRole('button', { name: 'Video' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: 'Project', exact: true })).toHaveText(project)
    await expect(page.getByRole('button', { name: 'Tags', exact: true })).toHaveText(tag)
    await expect(page.getByRole('button', { name: 'Date added' })).toHaveText('Last 7 days')
    await expect(articles).toHaveCount(1)
    await expect(card(page, target)).toBeVisible()

    // 收尾：删掉视图和这次运行的四份。
    await page.getByRole('button', { name: `Delete view ${view}` }).click()
    await expect(savedView).toHaveCount(0)
    await page.getByRole('button', { name: 'Clear filters' }).click()
    await purge(page, prefix, 4)
    await page.getByRole('button', { name: 'Project', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Manage projects and tags' }).click()
    await manage.getByRole('button', { name: `Delete ${project}` }).click()
    await expect(manage.getByText(project, { exact: true })).toHaveCount(0)
    await manage.getByRole('button', { name: `Delete ${tag}` }).click()
    await expect(manage.getByText(tag, { exact: true })).toHaveCount(0)
    await manage.getByRole('button', { name: 'Done' }).click()
  })

  // M1.1-D11 / P-7.1：Home 上能看到刚收集的内容和占用的空间，并能从这里打开资产。
  test('shows a new upload on Home, counts it in storage and opens it in the library', async ({ page }) => {
    const run = Date.now()
    const title = `home-${run}`
    const png = solidPng(Math.floor(run / 7) % 256, Math.floor(run / 131) % 256, Math.floor(run / 1999) % 256)
    interface UsageBody {
      data: { assetCount: number; storageBytes: number }
    }

    await signIn(page.request)
    const loaded = page.waitForResponse(
      response => new URL(response.url()).pathname.endsWith('/usage') && response.ok()
    )
    await page.goto('/home')
    await expect(page.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
    const usageUrl = (await loaded).url()
    const usage = async () => ((await (await page.request.get(usageUrl)).json()) as UsageBody).data
    const before = await usage()

    await upload(page, `${title}.png`, png)
    const recent = page.getByRole('region', { name: 'Recently added' })
    const item = recent.getByRole('listitem').first()
    await expect(item).toContainText(title, { timeout: 20_000 })
    await expect(item).toHaveAttribute('data-status', 'ready', { timeout: 20_000 })
    await expect(item.locator('img')).toBeVisible({ timeout: 10_000 })

    // 用量：多了一个资产；占用的空间至少多了原始文件，缩略图生成后还会再多一点。
    await expect(async () => {
      const after = await usage()
      expect(after.assetCount).toBe(before.assetCount + 1)
      expect(after.storageBytes).toBeGreaterThan(before.storageBytes + png.length)
    }).toPass({ timeout: 20_000 })
    const storage = page.getByRole('region', { name: 'Storage' })
    await expect(storage).toContainText(`${before.assetCount + 1} asset`)
    await expect(storage.getByRole('listitem').filter({ hasText: 'Image' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'In progress' })).toContainText('Nothing is running right now.', {
      timeout: 20_000
    })

    // 从 Home 打开：跳到资产库，并直接打开这个资产的详情。
    const detailRequest = page.waitForResponse(response =>
      /\/assets\/[0-9a-f-]{36}$/.test(new URL(response.url()).pathname)
    )
    await item.getByRole('button', { name: `Open ${title}` }).click()
    await expect(page).toHaveURL(/\/library$/)
    await expect(page.getByTestId('asset-detail').getByRole('heading', { name: title })).toBeVisible()
    await page.keyboard.press('Escape')

    // M1.3 C-1.5：浏览器插件「最近收集」里的链接带着资产 id 打开资产库，直接显示这个资产的详情；
    // 打开后 id 从地址里去掉，关掉详情再刷新不会又弹出来。
    const assetId = new URL((await detailRequest).url()).pathname.split('/').pop()
    await page.goto(`/library?asset=${assetId}`)
    await expect(page.getByTestId('asset-detail').getByRole('heading', { name: title })).toBeVisible()
    await expect(page).toHaveURL(/\/library$/)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('asset-detail')).toBeHidden()
    await purge(page, title, 1)

    // 彻底删除后，占用的空间回到原来的数。
    await expect.poll(async () => (await usage()).storageBytes, { timeout: 10_000 }).toBe(before.storageBytes)
  })
})
