import type { Page } from '@playwright/test'

import { expect, test } from '@playwright/test'

/* eslint-disable playwright/no-skipped-test -- needs a workspace seeded with scripts/testing/seed-library.mjs */

/**
 * M1.1-A6：一万条资产时 Library 的滚动帧率和搜索耗时。
 * 先灌数据：pnpm dotenv -e .env -- node scripts/testing/seed-library.mjs --count 10000
 * 再运行：E2E_PERF=1 加上 library.spec.ts 用的那几个环境变量。结果打印在输出里，并写进测试附件。
 */
const apiBaseURL = process.env['E2E_API_BASE_URL'] ?? 'http://localhost:8000'
const ownerEmail = process.env['E2E_OWNER_EMAIL']
const ownerPassword = process.env['E2E_OWNER_PASSWORD']
const MIN_ASSETS = Number(process.env['E2E_PERF_MIN_ASSETS'] ?? 10_000)
const MIN_FPS = 50
const MAX_SEARCH_P95_MS = 500

async function signIn(page: Page) {
  const response = await page.request.post(`${apiBaseURL}/api/auth/sign-in/email`, {
    headers: { Origin: new URL(process.env['BASE_URL'] ?? apiBaseURL).origin },
    data: { email: ownerEmail, password: ownerPassword, rememberMe: false }
  })
  expect(response.ok(), `sign in: ${response.status()}`).toBe(true)
}

function percentile(sorted: number[], fraction: number): number {
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)] ?? 0
}

/** 只是节奏上的停顿（两次滚轮之间、跳转后等画面稳定），不是在等某个界面状态。 */
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** 一页一页数资产，数到够为止，顺便记下每次翻页接口的耗时。 */
async function countAssets(page: Page, listUrl: URL, enough: number) {
  const pageTimes: number[] = []
  let counted = 0
  let cursor: string | null = null
  do {
    const url = new URL(listUrl)
    url.searchParams.set('limit', '100')
    if (cursor) url.searchParams.set('cursor', cursor)
    const started = Date.now()
    const response = await page.request.get(url.toString())
    pageTimes.push(Date.now() - started)
    const body = (await response.json()) as { data: { items: unknown[]; nextCursor: string | null } }
    counted += body.data.items.length
    cursor = body.data.nextCursor
  } while (cursor && counted < enough)
  return { counted, pageTimes }
}

/** 一边像滚轮那样连续滚动，一边记录每一帧的间隔。 */
async function scrollAndMeasure(page: Page, seconds: number, direction: 1 | -1) {
  const box = await page.getByRole('main').boundingBox()
  if (!box) throw new Error('The library is not on screen')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.evaluate(() => {
    const frames: number[] = []
    const state = { frames, running: true }
    ;(window as unknown as { __frames: typeof state }).__frames = state
    let last = performance.now()
    const tick = (now: number) => {
      frames.push(now - last)
      last = now
      if (state.running) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const until = Date.now() + seconds * 1000
  while (Date.now() < until) {
    await page.mouse.wheel(0, 120 * direction)
    await pause(16)
  }
  const frames = await page.evaluate(() => {
    const state = (window as unknown as { __frames: { frames: number[]; running: boolean } }).__frames
    state.running = false
    return state.frames.slice(1)
  })
  const sorted = [...frames].sort((a, b) => a - b)
  const total = frames.reduce((sum, frame) => sum + frame, 0)
  return {
    fps: Math.round((frames.length / total) * 1000 * 10) / 10,
    p95FrameMs: Math.round(percentile(sorted, 0.95) * 10) / 10,
    worstFrameMs: Math.round((sorted[sorted.length - 1] ?? 0) * 10) / 10,
    framesOver50Ms: frames.filter(frame => frame > 50).length
  }
}

test.describe('@m1.1 @perf library at ten thousand assets', () => {
  test.skip(!process.env['E2E_PERF'] || !ownerEmail || !ownerPassword, 'Set E2E_PERF=1 and the E2E owner credentials')
  test.setTimeout(15 * 60_000)

  test('A6 scrolls at 50 fps or better and answers a search within 500 ms at the 95th percentile', async ({ page }) => {
    await signIn(page)
    const firstPage = page.waitForResponse(
      response => /\/assets$/.test(new URL(response.url()).pathname) && response.ok()
    )
    await page.goto('/library')
    const listUrl = new URL((await firstPage).url())
    await expect(page.getByRole('article').first()).toBeVisible()

    // 确认数据量，顺便量接口翻页的耗时。
    const { counted, pageTimes } = await countAssets(page, listUrl, MIN_ASSETS)
    expect(counted, 'seed the workspace with scripts/testing/seed-library.mjs first').toBeGreaterThanOrEqual(MIN_ASSETS)

    // 一、刚打开时滚动（列表里只有前几页）。
    const top = await scrollAndMeasure(page, 6, 1)

    // 二、一直滚到全部加载完，再在一万条都在页面里的状态下来回滚动。
    const main = page.getByRole('main')
    const grid = page.getByTestId('library-grid')
    const loadStarted = Date.now()
    await expect(async () => {
      await main.evaluate(element => element.scrollTo({ top: element.scrollHeight }))
      expect(Number(await grid.getAttribute('data-total'))).toBeGreaterThanOrEqual(MIN_ASSETS)
    }).toPass({ timeout: 10 * 60_000, intervals: [150] })
    const loadAllMs = Date.now() - loadStarted
    // 一万条都加载了，但页面里只画视口附近的那些。
    const drawn = await page.getByRole('article').count()
    expect(drawn).toBeLessThan(200)
    const bottom = await scrollAndMeasure(page, 6, -1)
    await main.evaluate(element => element.scrollTo({ top: element.scrollHeight / 2 }))
    await pause(500)
    const middle = await scrollAndMeasure(page, 6, 1)
    console.log(`library-perf scroll ${JSON.stringify({ top, bottom, middle, loadAllMs })}`)

    // 三、搜索：从敲完最后一个字到结果画在屏幕上。先等搜索索引追上灌入的数据。
    await main.evaluate(element => element.scrollTo({ top: 0 }))
    const search = page.getByRole('searchbox', { name: 'Search by name' })
    const probe = new URL(listUrl)
    // 最后灌入的那一条，标题以它的序号结尾。
    probe.searchParams.set('q', String(MIN_ASSETS))
    await expect(async () => {
      const body = (await (await page.request.get(probe.toString())).json()) as { data: { items: unknown[] } }
      expect(body.data.items.length).toBeGreaterThan(0)
    }).toPass({ timeout: 5 * 60_000, intervals: [2000] })

    const queries = [
      'harbor',
      'quiet market',
      'skyline 42',
      '街景',
      'golden',
      'harbor 9',
      'urban skyline',
      '晨间 访谈',
      'misty',
      'teaser 1234',
      'northern',
      'storyboard',
      'hidden harbor',
      'northern 77',
      'interview',
      '城市',
      'bright teaser',
      '城市 5000',
      'market',
      'quiet'
    ]
    // 在页面里计时：最后一次输入的时刻，和之后每次画面更新（下一帧）的时刻、当时排在第一的标题。
    await page.evaluate(() => {
      // 前面已经加载过上万个资源，默认的资源计时缓冲区早就满了。
      performance.clearResourceTimings()
      performance.setResourceTimingBufferSize(100_000)
      const state = { keyAt: 0, updates: [] as Array<{ at: number; first: string | null }> }
      ;(window as unknown as { __search: typeof state }).__search = state
      // 用 input 事件而不是按键：中文等不经过键盘事件的输入也算得到。
      window.addEventListener('input', () => (state.keyAt = performance.now()), { capture: true })
      let pending = false
      new MutationObserver(() => {
        if (pending) return
        pending = true
        requestAnimationFrame(() => {
          pending = false
          state.updates.push({
            at: performance.now(),
            first: document.querySelector('article h3')?.textContent ?? null
          })
        })
      }).observe(document.querySelector('main') as HTMLElement, { childList: true, subtree: true, characterData: true })
    })
    const searchTimes: number[] = []
    const searchSteps: Array<Record<string, unknown>> = []
    for (const query of queries) {
      const answered = page.waitForResponse(response => {
        const url = new URL(response.url())
        return /\/assets$/.test(url.pathname) && url.searchParams.get('q') === query
      })
      // 前面的字一次填好（直接替换上一个查询），最后一个字单独敲：计时从这一下开始。
      await search.fill(query.slice(0, -1))
      await search.pressSequentially(query.slice(-1))
      const response = await answered
      expect(response.ok()).toBe(true)
      const body = (await response.json()) as { data: { items: Array<{ title: string }> } }
      const first = body.data.items[0]?.title
      expect(first, `"${query}" should match seeded assets`).toBeTruthy()
      await expect(page.getByRole('article').first().getByRole('heading')).toHaveText(first as string)
      const elapsed = await page.evaluate(
        ({ url, title }) => {
          const state = (
            window as unknown as { __search: { keyAt: number; updates: Array<{ at: number; first: string | null }> } }
          ).__search
          const entry = performance
            .getEntriesByType('resource')
            .filter(resource => resource.name === url)
            .pop() as PerformanceResourceTiming | undefined
          const responded = entry?.responseEnd ?? state.keyAt
          // 结果画出来的时刻：收到回应之后第一次画面更新；如果画面本来就是这个结果，就以收到回应为准。
          const drawn = state.updates.find(update => update.at >= responded && update.first === title)
          return {
            total: Math.round((drawn?.at ?? responded) - state.keyAt),
            toRequest: entry ? Math.round(entry.startTime - state.keyAt) : null,
            request: entry ? Math.round(entry.responseEnd - entry.startTime) : null,
            toScreen: drawn ? Math.round(drawn.at - responded) : 0
          }
        },
        { url: response.url(), title: first as string }
      )
      searchTimes.push(elapsed.total)
      searchSteps.push({ query, ...elapsed })
    }
    console.log(`library-perf search ${JSON.stringify(searchSteps)}`)
    const sortedSearch = [...searchTimes].sort((a, b) => a - b)
    const sortedPages = [...pageTimes].sort((a, b) => a - b)

    const result = {
      assets: counted,
      drawn,
      scroll: { top, bottom, middle },
      loadAllSeconds: Math.round(loadAllMs / 1000),
      listPageMs: { median: percentile(sortedPages, 0.5), p95: percentile(sortedPages, 0.95) },
      searchMs: {
        median: percentile(sortedSearch, 0.5),
        p95: percentile(sortedSearch, 0.95),
        worst: sortedSearch[sortedSearch.length - 1]
      }
    }
    console.log(`library-perf ${JSON.stringify(result)}`)
    await test
      .info()
      .attach('library-perf.json', { body: JSON.stringify(result, null, 2), contentType: 'application/json' })

    for (const [where, measured] of Object.entries(result.scroll)) {
      expect(measured.fps, `scroll fps (${where})`).toBeGreaterThanOrEqual(MIN_FPS)
    }
    expect(result.searchMs.p95, 'search p95').toBeLessThanOrEqual(MAX_SEARCH_P95_MS)
  })
})
