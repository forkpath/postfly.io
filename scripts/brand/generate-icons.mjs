#!/usr/bin/env node
/**
 * 由 docs/brand 的 Logo 母版生成五端图标（Web / Desktop / Mobile / Extension）。
 *
 * 用法：pnpm brand:icons
 * 依赖仓库已安装的 Playwright Chromium 光栅化 SVG（或用 CHROMIUM_PATH 指定）；ICO / ICNS 由 PNG 直接封装，不需要额外工具。
 * 图形几何与颜色只在这里维护；docs/brand/svg 的母版也由本脚本生成，改动后重新运行即可。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from '@playwright/test'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

// 「管道环」：8x × 12x 网格，只用直线和整圆。
// 竖笔（12x）是书页的边，顶边 4x 保留纸张直角；四个圆半径 4x/3x/2x/1x，全部内切于竖笔上的同一点 T(0, 4x)，
// 圆与圆之间的空隙在 T 点为零、在右侧最宽，像从书底望进卷起的书页，也像从管浪里看出去。
const RINGS = [
  [4, 4, 4],
  [3, 4, 3],
  [2, 4, 2],
  [1, 4, 1]
]
const SIMPLE_RINGS = [RINGS[0], RINGS[2]]
// 圆角规则：所有圆角都等于最小的 1x 圆——左上角、竖笔与碗底的内角、竖笔底端（宽 2x，两个 r1x 合成半圆）
const SILHOUETTE = 'M0 1A1 1 0 0 1 1 0H4A4 4 0 0 1 4 8H3A1 1 0 0 0 2 9V11A1 1 0 0 1 0 11Z'
const LINE_WIDTH = 0.42
// 图形外框（网格单位），place() 用它把图形居中
const BOX = { x: 0, y: 0, w: 8, h: 12 }

const PALETTE = {
  // 依次为：外轮廓（书页外侧）、3x 圆、2x 圆（最深处）、1x 圆（隧道尽头的光）、线框色
  light: { layers: ['#56673A', '#7C8E58', '#2B3420', '#E4EAD2'], line: '#1A1C18', word: '#1A1C18' },
  dark: { layers: ['#B4C38C', '#7C8E58', '#2B3420', '#F3F2EC'], line: '#F3F2EC', word: '#F3F2EC' },
  mono: { layers: ['#000000'], line: '#000000', word: '#000000' },
  // App 图标（深苔底板）：外层浅、越往里越暗，尽头一点白光
  icon: { layers: ['#C4D19C', '#8FA06A', '#3A4728', '#F6F7EC'], line: '#F6F7EC', word: '#F6F7EC' }
}

// App 图标底板渐变（深苔底）；Android 自适应图标的背景色取其中间值，见 app.config.ts
const TILE = { from: '#46552F', to: '#1C2313' }

const circle = ([cx, cy, r], attrs) => `<circle cx="${cx}" cy="${cy}" r="${r}" ${attrs}/>`

/** 填充版：外轮廓 + 三个内切圆，由明暗表现隧道深度 */
const fillMark = tone => {
  const [outer, ...inner] = PALETTE[tone].layers
  return (
    `<path d="${SILHOUETTE}" fill="${outer}"/>` +
    RINGS.slice(1)
      .map((ring, i) => circle(ring, `fill="${inner[i]}"`))
      .join('')
  )
}

/** 单色剪影：外轮廓挖去 3x 圆，留出 1x 圆，单色也能读出隧道 */
const monoMark = color =>
  `<path d="${SILHOUETTE} M0 4A3 3 0 1 0 6 4A3 3 0 1 0 0 4Z" fill="${color}" fill-rule="evenodd"/>` +
  circle(RINGS[3], `fill="${color}"`)

/** 线框版：竖笔 + 顶边 + 内切圆；simple 只保留 4x 与 2x 两个圆，用于 32px 以下 */
const lineMark = (color, { simple = false, width = LINE_WIDTH } = {}) =>
  `<path d="M0 12V1A1 1 0 0 1 1 0H4" fill="none" stroke="${color}" stroke-width="${width}"/>` +
  (simple ? SIMPLE_RINGS : RINGS)
    .map(ring => circle(ring, `fill="none" stroke="${color}" stroke-width="${width}"`))
    .join('')

const mark = tone => (tone === 'mono' ? monoMark('#000000') : fillMark(tone))

// 字标 postfly：同一网格上逐字绘制的单线字，x 高 5、升部 7.5、降部 2.6、笔画 0.8
// p 的碗不封口；t 与 f 共用横笔；t 与 l 同样的底钩；y 右笔下降后向左回钩
const WORD = [
  'M0.4 2.6 V-2.5',
  'M0.4 -2.5 A2.1 2.1 0 1 1 1.295 -0.78',
  'M6.3 -2.5 A2.1 2.1 0 1 1 10.5 -2.5 A2.1 2.1 0 1 1 6.3 -2.5',
  'M15.069 -4.043 A1.55 1.05 0 1 0 13.7 -2.5 A1.55 1.05 0 1 1 12.331 -0.957',
  'M17.9 -6.5 V-1.65 A1.25 1.25 0 0 0 19.15 -0.4 H19.6',
  'M21 0 V-5.65 A1.45 1.45 0 0 1 22.45 -7.1 H22.8',
  'M16.55 -4.6 H22.45',
  'M24.5 -7.5 V-1.65 A1.25 1.25 0 0 0 25.75 -0.4 H26.2',
  'M27.6 -5 V-2.5 A2.1 2.1 0 0 0 31.8 -2.5',
  'M31.8 -5 V0.6 A1.6 1.6 0 0 1 30.2 2.2 H29.7'
]
const WORD_BOX = { x: 0, y: -7.5, w: 32.2, h: 10.1 }
const wordmark = color => WORD.map(d => `<path d="${d}" fill="none" stroke="${color}" stroke-width="0.8"/>`).join('')
// 组合：字标升部顶线对齐标志顶边，基线对齐碗部下沿（8x），间距 2x
const LOCKUP_WORD = 'translate(10 8) scale(1.0667)'
const LOCKUP_BOX = { w: 44.35, h: 12 }

/** 把网格图形放进 size×size 画布，图形高度占 ratio，居中 */
const place = (size, ratio, body) => {
  const k = (size * ratio) / BOX.h
  const tx = size / 2 - (BOX.x + BOX.w / 2) * k
  const ty = size / 2 - (BOX.y + BOX.h / 2) * k
  return `<g transform="translate(${tx} ${ty}) scale(${k})">${body}</g>`
}

const gradient = id =>
  `<linearGradient id="${id}" x1="0.2" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="${TILE.from}"/><stop offset="1" stop-color="${TILE.to}"/></linearGradient>`

const svg = (size, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${body}</svg>`

/** 全出血方形图标（iOS、PWA、apple-touch）：系统自己加圆角 */
const fullBleed = (size, ratio = 0.56) =>
  svg(
    size,
    `<defs>${gradient('bg')}</defs><rect width="${size}" height="${size}" fill="url(#bg)"/>` +
      place(size, ratio, mark('icon'))
  )

/** macOS / Windows 图标：824/1024 圆角矩形 + 投影，四周透明 */
const roundedTile = size => {
  const s = size / 1024
  const inset = 100 * s
  const w = 824 * s
  return svg(
    size,
    `<defs>${gradient('bg')}<filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="${10 * s}" stdDeviation="${12 * s}" flood-color="#28261E" flood-opacity="0.28"/></filter></defs>` +
      `<rect x="${inset}" y="${inset}" width="${w}" height="${w}" rx="${185 * s}" fill="url(#bg)" filter="url(#sh)"/>` +
      `<rect x="${inset + s}" y="${inset + s}" width="${w - 2 * s}" height="${w - 2 * s}" rx="${184 * s}" fill="none" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="${2 * s}"/>` +
      place(size, (824 / 1024) * 0.56, mark('icon'))
  )
}

/** 透明底，只有图形 */
const bare = (size, ratio, tone = 'light') => svg(size, place(size, ratio, mark(tone)))

// 本机 Chromium 版本与仓库 Playwright 不一致时，用 CHROMIUM_PATH 指定可执行文件
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const page = await browser.newPage()
const render = async (markup, size, { opaque = false } = {}) => {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<html><body style="margin:0;background:transparent">${markup}</body></html>`)
  return page.screenshot({ omitBackground: !opaque, clip: { x: 0, y: 0, width: size, height: size } })
}

const write = (path, data) => {
  const full = resolve(root, path)
  mkdirSync(dirname(full), { recursive: true })
  writeFileSync(full, data)
  console.log('  ', path)
}

/** ICO：每个尺寸直接内嵌 PNG（Windows Vista 起支持） */
const ico = pngs => {
  const header = Buffer.alloc(6 + pngs.length * 16)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(pngs.length, 4)
  let offset = header.length
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + i * 16
    header.writeUInt8(size >= 256 ? 0 : size, e)
    header.writeUInt8(size >= 256 ? 0 : size, e + 1)
    header.writeUInt16LE(1, e + 4)
    header.writeUInt16LE(32, e + 6)
    header.writeUInt32LE(data.length, e + 8)
    header.writeUInt32LE(offset, e + 12)
    offset += data.length
  })
  return Buffer.concat([header, ...pngs.map(p => p.data)])
}

/** ICNS：按 OSType 内嵌 PNG */
const ICNS_TYPES = { 16: 'icp4', 32: 'icp5', 64: 'icp6', 128: 'ic07', 256: 'ic08', 512: 'ic09', 1024: 'ic10' }
const icns = pngs => {
  const chunks = pngs.map(({ size, data }) => {
    const head = Buffer.alloc(8)
    head.write(ICNS_TYPES[size], 0, 'ascii')
    head.writeUInt32BE(data.length + 8, 4)
    return Buffer.concat([head, data])
  })
  const body = Buffer.concat(chunks)
  const head = Buffer.alloc(8)
  head.write('icns', 0, 'ascii')
  head.writeUInt32BE(body.length + 8, 4)
  return Buffer.concat([head, body])
}

const many = async (fn, sizes) => Promise.all(sizes.map(async size => ({ size, data: await render(fn(size), size) })))

console.log('Masters')
const master = (path, viewBox, body, label = 'Postfly') =>
  write(
    `docs/brand/svg/${path}`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${label}">${body}</svg>\n`
  )
const LINE_VIEW = `${-LINE_WIDTH / 2} ${-LINE_WIDTH / 2} ${8 + LINE_WIDTH} ${12 + LINE_WIDTH / 2}`
master('mark-light.svg', '0 0 8 12', fillMark('light'))
master('mark-dark.svg', '0 0 8 12', fillMark('dark'))
master('mark-mono.svg', '0 0 8 12', monoMark('currentColor'))
master('mark-line-light.svg', LINE_VIEW, lineMark(PALETTE.light.line))
master('mark-line-dark.svg', LINE_VIEW, lineMark(PALETTE.dark.line))
master('mark-line-simple.svg', '-0.3 -0.3 8.6 12.3', lineMark('currentColor', { simple: true, width: 0.6 }))
master('mark-current-color.svg', LINE_VIEW, lineMark('currentColor'))
const WORD_VIEW = `${WORD_BOX.x} ${WORD_BOX.y} ${WORD_BOX.w} ${WORD_BOX.h}`
master('wordmark-light.svg', WORD_VIEW, wordmark(PALETTE.light.word), 'postfly')
master('wordmark-dark.svg', WORD_VIEW, wordmark(PALETTE.dark.word), 'postfly')
master('wordmark-current-color.svg', WORD_VIEW, wordmark('currentColor'), 'postfly')
const LOCK_VIEW = `0 0 ${LOCKUP_BOX.w} ${LOCKUP_BOX.h}`
for (const tone of ['light', 'dark'])
  master(
    `lockup-horizontal-${tone}.svg`,
    LOCK_VIEW,
    fillMark(tone) + `<g transform="${LOCKUP_WORD}">${wordmark(PALETTE[tone].word)}</g>`
  )

console.log('Web')
const faviconPngs = []
for (const size of [16, 32, 48]) {
  faviconPngs.push({ size, data: await render(bare(size, 0.92), size) })
}
write('apps/web/public/favicon.ico', ico(faviconPngs))
write('apps/web/public/favicon-16x16.png', faviconPngs[0].data)
write('apps/web/public/favicon-32x32.png', faviconPngs[1].data)
write('apps/web/public/apple-touch-icon.png', await render(fullBleed(180), 180, { opaque: true }))
write('apps/web/public/android-chrome-192x192.png', await render(fullBleed(192), 192, { opaque: true }))
write('apps/web/public/android-chrome-512x512.png', await render(fullBleed(512), 512, { opaque: true }))
write('apps/web/public/maskable-512x512.png', await render(fullBleed(512, 0.42), 512, { opaque: true }))
write(
  'apps/web/public/favicon.svg',
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 0 12 12"><style>${PALETTE.light.layers.map((c, i) => `.l${i}{fill:${c}}`).join('')}@media (prefers-color-scheme:dark){${PALETTE.dark.layers.map((c, i) => `.l${i}{fill:${c}}`).join('')}}</style><path class="l0" d="${SILHOUETTE}"/>${RINGS.slice(
    1
  )
    .map((ring, i) => circle(ring, `class="l${i + 1}"`))
    .join('')}</svg>\n`
)
write('apps/desktop/public/favicon.ico', ico(faviconPngs))

console.log('Desktop')
write('apps/desktop/build-resources/icon.png', await render(roundedTile(1024), 1024))
write('apps/desktop/build-resources/icon.ico', ico(await many(roundedTile, [16, 24, 32, 48, 64, 128, 256])))
write('apps/desktop/build-resources/icon.icns', icns(await many(roundedTile, [16, 32, 64, 128, 256, 512, 1024])))

console.log('Mobile')
write('apps/mobile/public/images/icon/ios.png', await render(fullBleed(1024), 1024, { opaque: true }))
// Android 自适应图标：前景放在中间 66% 安全区内，背景色见 app.config.ts
write('apps/mobile/public/images/icon/android/adaptive.png', await render(bare(1024, 0.4, 'icon'), 1024))
write('apps/mobile/public/images/icon/android/monochrome.png', await render(bare(1024, 0.4, 'mono'), 1024))
write('apps/mobile/public/images/splash/splash.png', await render(bare(512, 0.7), 512))
write('apps/mobile/public/images/splash/splash-dark.png', await render(bare(512, 0.7, 'dark'), 512))

console.log('Extension')
// WXT auto-icons 从这张图生成 16/32/48/96/128
write('apps/extension/src/assets/icon.png', await render(bare(1024, 0.9), 1024))

await browser.close()
