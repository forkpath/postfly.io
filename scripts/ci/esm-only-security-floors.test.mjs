/**
 * 跨主版本安全下限的回归
 *
 * pnpm-workspace.yaml 把 domutils、parse5、plist 提到了只发布 ESM 的修复版本，
 * 而依赖它们的包（css-select、htmlparser2、jsdom、simple-plist 等）声明的仍是旧主版本，并用 require 加载。
 * 这里从每个真实安装的依赖方出发调用一次它们的公开功能，确认新版本能被加载、导出与行为没有变。
 *
 * 运行：pnpm ci:checks（需要先安装依赖）。移除某条下限时，同时删掉对应用例。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

import { parse } from 'yaml'

const root = resolve(import.meta.dirname, '../..')
const store = resolve(root, 'node_modules/.pnpm')
// 以锁文件为准：store 里可能留有旧安装的残余版本。
const locked = new Set(Object.keys(parse(readFileSync(resolve(root, 'pnpm-lock.yaml'), 'utf8')).packages ?? {}))

/** 每个已安装的 `name@version`（同一版本的多个 peer 变体只取一个）及其 require。 */
function installed(name) {
  const prefix = `${name.replace('/', '+')}@`
  const seen = new Map()
  for (const entry of readdirSync(store)) {
    if (!entry.startsWith(prefix)) continue
    const dir = join(store, entry, 'node_modules', name)
    const { version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    if (locked.has(`${name}@${version}`) && !seen.has(version))
      seen.set(version, { version, require: createRequire(join(dir, 'package.json')), dir })
  }
  assert.notEqual(seen.size, 0, `${name} is not installed; drop its case together with the override`)
  return [...seen.values()]
}

const versionOf = (from, name) => {
  // ESM-only 包不导出 package.json：从入口文件向上找清单。
  let dir = from.resolve(name)
  for (;;) {
    dir = resolve(dir, '..')
    try {
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
      if (manifest.name === name) return manifest.version
    } catch {
      // 继续向上
    }
  }
}
const major = version => Number(version.split('.')[0])

for (const { version, require } of installed('htmlparser2')) {
  test(`htmlparser2 ${version} parses, queries and serializes through domutils 4`, () => {
    assert.ok(major(versionOf(require, 'domutils')) >= 4)
    const { parseDocument, parseFeed, DomUtils } = require('htmlparser2')
    const document = parseDocument('<ul><li class="a">one</li><li>two <b>bold</b></li></ul>')
    const items = DomUtils.getElementsByTagName('li', document)
    assert.equal(items.length, 2)
    assert.equal(DomUtils.textContent(items[1]), 'two bold')
    assert.equal(DomUtils.getOuterHTML(items[0]), '<li class="a">one</li>')
    DomUtils.removeElement(items[0])
    assert.equal(DomUtils.getOuterHTML(document), '<ul><li>two <b>bold</b></li></ul>')
    const feed = parseFeed('<rss version="2.0"><channel><title>T</title><item><title>I</title></item></channel></rss>')
    assert.equal(feed.title, 'T')
    assert.equal(feed.items[0].title, 'I')
  })
}

for (const { version, require } of installed('css-select')) {
  test(`css-select ${version} selects with its default domutils adapter`, () => {
    assert.ok(major(versionOf(require, 'domutils')) >= 4)
    const { selectAll, selectOne, is } = require('css-select')
    const { parseDocument } = installed('htmlparser2')[0].require('htmlparser2')
    const document = parseDocument('<div id="r"><p class="x">a</p><span><p>b</p></span><p class="x y">c</p></div>')
    const matches = selectAll('#r > p.x', document)
    assert.deepEqual(
      matches.map(node => node.children[0].data),
      ['a', 'c']
    )
    assert.equal(selectOne('span p', document).children[0].data, 'b')
    assert.equal(is(matches[1], '.y:last-child'), true)
  })
}

for (const { version, require } of installed('svgo')) {
  test(`svgo ${version} still matches selectors when optimizing`, () => {
    assert.ok(major(versionOf(require, 'css-select')) >= 7)
    const { optimize } = require('svgo')
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><style>.a{fill:#f00}</style>' +
      '<rect class="a" width="4" height="4"/><rect id="drop" width="1" height="1"/></svg>'
    const { data } = optimize(svg, {
      plugins: ['inlineStyles', { name: 'removeAttributesBySelector', params: { selector: '#drop', attributes: 'id' } }]
    })
    assert.match(data, /<rect[^>]*style="fill:#f00"/)
    assert.doesNotMatch(data, /id="drop"/)
  })
}

for (const { version, require } of installed('jsdom')) {
  test(`jsdom ${version} parses and serializes HTML through parse5 8`, () => {
    assert.ok(major(versionOf(require, 'parse5')) >= 8)
    const { JSDOM } = require('jsdom')
    const dom = new JSDOM('<!doctype html><title>t</title><p id="a">x &amp; y</p><table><tr><td>c', {
      includeNodeLocations: true
    })
    const { document } = dom.window
    assert.equal(document.title, 't')
    assert.equal(document.getElementById('a').textContent, 'x & y')
    assert.equal(document.querySelector('td').closest('tbody').tagName, 'TBODY')
    assert.equal(dom.nodeLocation(document.getElementById('a')).startOffset, 31)
    document.body.insertAdjacentHTML('beforeend', '<template><b>in</b></template><svg><circle r="1"/></svg>')
    assert.equal(document.querySelector('template').content.firstChild.tagName, 'B')
    assert.equal(document.querySelector('circle').namespaceURI, 'http://www.w3.org/2000/svg')
    assert.match(dom.serialize(), /^<!DOCTYPE html><html><head><title>t<\/title><\/head><body><p id="a">x &amp; y<\/p>/)
    dom.window.close()
  })
}

const infoPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key>
  <string>io.postfly.example</string>
  <key>CFBundleURLTypes</key>
  <array>
    <dict>
      <key>CFBundleURLSchemes</key>
      <array>
        <string>postfly</string>
      </array>
    </dict>
  </array>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSAllowsArbitraryLoads</key>
  <false/>
  <key>BuildNumber</key>
  <integer>42</integer>
</dict>
</plist>
`
const infoObject = {
  CFBundleIdentifier: 'io.postfly.example',
  CFBundleURLTypes: [{ CFBundleURLSchemes: ['postfly'] }],
  LSMinimumSystemVersion: '12.0',
  NSAllowsArbitraryLoads: false,
  BuildNumber: 42
}

// simple-plist 是 Expo config plugins（经 xcode）改写 iOS 工程时用的；其余是 electron-builder 的 macOS 打包链。
for (const dependent of ['simple-plist', '@electron/osx-sign', '@electron/universal', 'app-builder-lib']) {
  for (const { version, require } of installed(dependent)) {
    test(`${dependent} ${version} reads and writes property lists through the fixed plist`, () => {
      assert.ok(major(versionOf(require, 'plist')) >= 5)
      const plist = require('plist')
      assert.deepEqual(plist.parse(infoPlist), infoObject)
      assert.deepEqual(plist.parse(plist.build(infoObject)), infoObject)
      assert.match(plist.build(infoObject), /<key>BuildNumber<\/key>\s*<integer>42<\/integer>/)
    })
  }
}

test('simple-plist round-trips an Info.plist file', () => {
  const [{ require }] = installed('simple-plist')
  const simplePlist = require('simple-plist')
  const dir = mkdtempSync(join(tmpdir(), 'plist-floor-'))
  try {
    const file = join(dir, 'Info.plist')
    writeFileSync(file, infoPlist)
    assert.deepEqual(simplePlist.readFileSync(file), infoObject)
    simplePlist.writeFileSync(file, { ...infoObject, BuildNumber: 43 })
    assert.equal(simplePlist.readFileSync(file).BuildNumber, 43)
    assert.deepEqual(simplePlist.parse(simplePlist.stringify(infoObject)), infoObject)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
