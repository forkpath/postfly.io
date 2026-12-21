import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// M0-A12：产品界面的导航与空状态文案在英文和中文里都有翻译，没有缺失的键。
const load = locale =>
  JSON.parse(readFileSync(new URL(`../../libs/i18n/src/translations/${locale}/product.json`, import.meta.url), 'utf8'))
const en = load('en')
const zh = load('zh')

function entries(value, prefix = '') {
  if (typeof value !== 'object' || value === null) return [[prefix, String(value)]]
  return Object.entries(value).flatMap(([key, child]) => entries(child, prefix ? `${prefix}.${key}` : key))
}
const placeholders = text => [...text.matchAll(/\{\{(\w+)\}\}/g)].map(match => match[1]).sort()

test('product copy defines exactly the same keys in English and Chinese', () => {
  assert.deepEqual(
    entries(zh)
      .map(([key]) => key)
      .sort(),
    entries(en)
      .map(([key]) => key)
      .sort()
  )
})

test('product copy has no empty value, no untranslated Chinese string and matching placeholders', () => {
  const english = new Map(entries(en))
  for (const [key, value] of entries(zh)) {
    const source = english.get(key)
    assert.notEqual(value.trim(), '', `zh ${key} is empty`)
    assert.notEqual(source.trim(), '', `en ${key} is empty`)
    // 只含占位符或符号的值（例如 "{{percent}}%"）两种语言相同是正常的。
    if (/[a-z]{3}/i.test(source.replace(/\{\{\w+\}\}/g, ''))) {
      assert.notEqual(value, source, `zh ${key} is not translated`)
    }
    assert.deepEqual(placeholders(value), placeholders(source), `${key} placeholders differ`)
  }
})

test('every primary section has a label and, unless its page is built, an empty state in both languages', () => {
  const paths = readFileSync(new URL('../../libs/studio/src/config/paths.ts', import.meta.url), 'utf8')
  const sections = [...paths.match(/app: \{([^}]*)\}/)[1].matchAll(/(\w+): '/g)].map(match => match[1])
  assert.deepEqual(sections, ['home', 'library', 'studio', 'radar', 'publish'])
  for (const locale of [en, zh]) {
    for (const section of sections) {
      assert.ok(locale.nav[section], `nav.${section}`)
      if (['library', 'studio'].includes(section)) continue
      assert.ok(locale.empty[section]?.title && locale.empty[section]?.description, `empty.${section}`)
    }
  }
})

// 营销站（apps/web 的 _marketing 路由）的文案在 marketing.json 的 site 键下，英文为主、中文为辅。
const site = locale =>
  JSON.parse(
    readFileSync(new URL(`../../libs/i18n/src/translations/${locale}/marketing.json`, import.meta.url), 'utf8')
  ).site

test('marketing site copy defines exactly the same keys in English and Chinese', () => {
  assert.deepEqual(
    entries(site('zh'))
      .map(([key]) => key)
      .sort(),
    entries(site('en'))
      .map(([key]) => key)
      .sort()
  )
})

test('marketing site copy has no empty value and matching placeholders', () => {
  const english = new Map(entries(site('en')))
  for (const [key, value] of entries(site('zh'))) {
    const source = english.get(key)
    assert.notEqual(value.trim(), '', `zh ${key} is empty`)
    assert.notEqual(source.trim(), '', `en ${key} is empty`)
    assert.deepEqual(placeholders(value), placeholders(source), `${key} placeholders differ`)
  }
})

test('marketing site copy follows the product glossary: 追踪 for following accounts, never 订阅', () => {
  for (const [key, value] of entries(site('zh'))) {
    assert.ok(!value.includes('订阅'), `zh ${key} uses 订阅`)
  }
})
