#!/usr/bin/env node
/**
 * 由 docs/brand 的 Logo 母版生成五端图标（Web / Desktop / Mobile / Extension）。
 *
 * 用法：pnpm brand:icons
 * 依赖仓库已安装的 Playwright Chromium 光栅化 SVG（或用 CHROMIUM_PATH 指定）；ICO / ICNS 由 PNG 直接封装，不需要额外工具。
 * 图形几何与颜色只在这里和 docs/brand/svg 维护，改动后重新运行即可。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from '@playwright/test'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

// 「卷页隧道」：64 网格，竖笔是平放的书页，弧线是翻起并卷回的书页，内侧是从书底看进去的隧道
const GEO = {
  front: 'M18 58V10H34A14 14 0 0 1 48 24',
  back: 'M48 23.5A14 14 0 0 1 34 38H30',
  surface: 'M22 14H34A10 10 0 0 1 34 34H22Z M24.96 31.04V19.28H31.68A5.88 5.88 0 0 1 31.68 31.04Z',
  far: 'M24.96 31.04V19.28H31.68A5.88 5.88 0 0 1 31.68 31.04Z',
  // 图形外框：x 14–52，y 6–58
  box: { x: 14, y: 6, w: 38, h: 52 }
}

const PALETTE = {
  light: { front: '#56673A', back: '#A9B884', tunnel: '#A9B884' },
  dark: { front: '#B4C38C', back: '#56673A', tunnel: '#56673A' },
  mono: { front: '#000000', back: '#000000', tunnel: '#000000' }
}

const TILE = { from: '#FAF9F4', to: '#DCE4C6' }

let gid = 0
const mark = (tone, { tunnel = true } = {}) => {
  const c = PALETTE[tone]
  const id = `t${gid++}`
  const inner = tunnel
    ? `<defs><radialGradient id="${id}" cx="32.3" cy="22.1" r="7" gradientUnits="userSpaceOnUse"><stop offset="0.35" stop-color="${c.tunnel}" stop-opacity="0.25"/><stop offset="1" stop-color="${c.tunnel}" stop-opacity="0.9"/></radialGradient></defs>` +
      `<path d="${GEO.surface}" fill="url(#${id})" fill-rule="evenodd"/>` +
      `<path d="${GEO.far}" fill="none" stroke="${c.tunnel}" stroke-width="1.4"/>`
    : ''
  return (
    inner +
    `<path d="${GEO.front}" fill="none" stroke="${c.front}" stroke-width="8"/>` +
    `<path d="${GEO.back}" fill="none" stroke="${c.back}" stroke-width="8"/>`
  )
}

/** 把 64 网格的图形放进 size×size 画布，图形高度占 ratio，居中 */
const place = (size, ratio, body) => {
  const k = (size * ratio) / GEO.box.h
  const tx = size / 2 - (GEO.box.x + GEO.box.w / 2) * k
  const ty = size / 2 - (GEO.box.y + GEO.box.h / 2) * k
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
      place(size, ratio, mark('light'))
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
      `<rect x="${inset + s}" y="${inset + s}" width="${w - 2 * s}" height="${w - 2 * s}" rx="${184 * s}" fill="none" stroke="#FFFFFF" stroke-opacity="0.7" stroke-width="${2 * s}"/>` +
      place(size, (824 / 1024) * 0.56, mark('light'))
  )
}

/** 透明底，只有图形 */
const bare = (size, ratio, tone = 'light', opts) => svg(size, place(size, ratio, mark(tone, opts)))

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

console.log('Web')
const faviconPngs = []
for (const size of [16, 32, 48]) {
  // 小尺寸去掉隧道细节，只保留书页正反两色
  faviconPngs.push({ size, data: await render(bare(size, 0.9, 'light', { tunnel: false }), size) })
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
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="13 5 40 54"><style>.f{stroke:${PALETTE.light.front}}.b{stroke:${PALETTE.light.back}}@media (prefers-color-scheme:dark){.f{stroke:${PALETTE.dark.front}}.b{stroke:${PALETTE.dark.back}}}</style><path class="f" d="${GEO.front}" fill="none" stroke-width="8"/><path class="b" d="${GEO.back}" fill="none" stroke-width="8"/></svg>\n`
)
write('apps/desktop/public/favicon.ico', ico(faviconPngs))

console.log('Desktop')
write('apps/desktop/build-resources/icon.png', await render(roundedTile(1024), 1024))
write('apps/desktop/build-resources/icon.ico', ico(await many(roundedTile, [16, 24, 32, 48, 64, 128, 256])))
write('apps/desktop/build-resources/icon.icns', icns(await many(roundedTile, [16, 32, 64, 128, 256, 512, 1024])))

console.log('Mobile')
write('apps/mobile/public/images/icon/ios.png', await render(fullBleed(1024), 1024, { opaque: true }))
// Android 自适应图标：前景放在中间 66% 安全区内，背景色见 app.config.ts
write('apps/mobile/public/images/icon/android/adaptive.png', await render(bare(1024, 0.4), 1024))
write(
  'apps/mobile/public/images/icon/android/monochrome.png',
  await render(bare(1024, 0.4, 'mono', { tunnel: false }), 1024)
)
write('apps/mobile/public/images/splash/splash.png', await render(bare(512, 0.7), 512))
write('apps/mobile/public/images/splash/splash-dark.png', await render(bare(512, 0.7, 'dark'), 512))

console.log('Extension')
// WXT auto-icons 从这张图生成 16/32/48/96/128；工具栏尺寸很小，用无隧道的简化版
write('apps/extension/src/assets/icon.png', await render(bare(1024, 0.86, 'light', { tunnel: false }), 1024))

await browser.close()
