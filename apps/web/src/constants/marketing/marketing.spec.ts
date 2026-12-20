import { describe, expect, it } from 'vitest'

import { JOURNEY_STEPS } from '~/components/marketing/landing/journey'
import { loadSiteCopy, lookup } from '~/components/marketing/test-support'

import { clientForPlatform, CLIENTS, detectPlatform, FEATURE_IDS } from './clients'
import { contactMailto, validateContact } from './contact'
import { FAQ_CATEGORIES, filterFaq, HOME_FAQ_IDS, PRICING_FAQ_IDS } from './faq'
import { COMPARE_GROUPS, formatPrice, HIGHLIGHT_IDS, monthlyPrice, PLAN_IDS, PLANS, yearlySaving } from './plans'
import { CONTACT_EMAIL } from './site'

describe('plans', () => {
  it('prices follow the PRD: Free $0, Plus $6 or $60 a year, Pro $15 or $150 a year', () => {
    expect(PLANS.map(plan => [plan.id, plan.monthly, plan.yearly])).toEqual([
      ['free', 0, 0],
      ['plus', 6, 60],
      ['pro', 15, 150]
    ])
  })

  it('shows the yearly price as a monthly amount and keeps cents only when needed', () => {
    const [free, plus, pro] = PLANS
    if (!free || !plus || !pro) throw new Error('three plans expected')
    expect(formatPrice(monthlyPrice(plus, 'monthly'))).toBe('$6')
    expect(formatPrice(monthlyPrice(plus, 'yearly'))).toBe('$5')
    expect(formatPrice(monthlyPrice(pro, 'yearly'))).toBe('$12.50')
    expect(formatPrice(monthlyPrice(free, 'yearly'))).toBe('$0')
  })

  it('yearly billing saves exactly two months on paid plans', () => {
    for (const plan of PLANS.filter(item => item.monthly > 0)) {
      expect(yearlySaving(plan)).toBe(plan.monthly * 2)
    }
  })

  it('highlights exactly one plan', () => {
    expect(PLANS.filter(plan => plan.featured).map(plan => plan.id)).toEqual(['plus'])
  })
})

describe('copy coverage', () => {
  // 页面上的键由数据拼出来，这里保证每个键在两种语言里都有文案。
  const keys = [
    ...PLAN_IDS.flatMap(plan => [
      `pricing.plans.${plan}.name`,
      `pricing.plans.${plan}.tagline`,
      `pricing.plans.${plan}.cta`,
      ...HIGHLIGHT_IDS.map(id => `pricing.plans.${plan}.highlights.${id}`)
    ]),
    ...COMPARE_GROUPS.flatMap(group => [
      `pricing.compare.groups.${group.id}`,
      ...group.rows.flatMap(row => [
        `pricing.compare.rows.${row.id}`,
        ...PLAN_IDS.filter(plan => row.cells[plan] === 'text').map(plan => `pricing.compare.values.${row.id}.${plan}`)
      ])
    ]),
    ...FAQ_CATEGORIES.flatMap(group => [
      `faq.categories.${group.id}`,
      ...group.items.flatMap(id => [`faq.items.${id}.q`, `faq.items.${id}.a`])
    ]),
    ...CLIENTS.flatMap(client => [
      `download.clients.${client.id}.name`,
      `download.clients.${client.id}.tagline`,
      `download.clients.${client.id}.body`,
      `download.clients.${client.id}.requirement`,
      ...FEATURE_IDS.map(id => `download.clients.${client.id}.features.${id}`),
      ...client.downloads.map(download => `download.platforms.${download.platform}`)
    ]),
    ...JOURNEY_STEPS.flatMap(step => [
      `journey.steps.${step.id}.client`,
      `journey.steps.${step.id}.title`,
      `journey.steps.${step.id}.body`,
      ...['a', 'b', 'c'].map(id => `journey.steps.${step.id}.features.${id}`)
    ])
  ]

  it.each(['en', 'zh'] as const)('every data-driven key has %s copy', locale => {
    const copy = loadSiteCopy(locale)
    expect(keys.filter(key => !lookup(copy, key))).toEqual([])
  })

  it('pricing copy states the same numbers as the plan data', () => {
    const copy = loadSiteCopy('en')
    expect(lookup(copy, 'pricing.compare.values.storage.free')).toBe('5 GB')
    expect(lookup(copy, 'pricing.compare.values.storage.plus')).toBe('100 GB')
    expect(lookup(copy, 'pricing.compare.values.storage.pro')).toBe('1 TB')
    expect(lookup(copy, 'pricing.compare.values.credits.pro')).toBe('8,000')
    expect(lookup(copy, 'pricing.addon.price')).toBe('$5 for 4,000 credits')
  })

  it('home and pricing FAQ picks exist in the full list', () => {
    const all = FAQ_CATEGORIES.flatMap(group => [...group.items]) as string[]
    expect([...HOME_FAQ_IDS, ...PRICING_FAQ_IDS].filter(id => !all.includes(id))).toEqual([])
    expect(new Set(all).size).toBe(all.length)
  })
})

describe('filterFaq', () => {
  const entries = [
    { id: 'a', category: 'general', question: 'What is Postfly?', answer: 'A tool for digital assets.' },
    { id: 'b', category: 'billing', question: 'Can I cancel?', answer: 'Yes, at any time.' },
    { id: 'c', category: 'billing', question: 'How do I pay?', answer: 'By card on the web.' }
  ] as const

  it('filters by category', () => {
    expect(filterFaq(entries, 'billing', '').map(entry => entry.id)).toEqual(['b', 'c'])
    expect(filterFaq(entries, 'all', '')).toHaveLength(3)
  })

  it('matches the query against questions and answers, ignoring case and outer spaces', () => {
    expect(filterFaq(entries, 'all', '  CARD ').map(entry => entry.id)).toEqual(['c'])
    expect(filterFaq(entries, 'all', 'postfly').map(entry => entry.id)).toEqual(['a'])
    expect(filterFaq(entries, 'general', 'cancel')).toEqual([])
  })
})

describe('download clients', () => {
  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)', 'ios', 'mobile'],
    ['Mozilla/5.0 (Linux; Android 16; Pixel 10)', 'android', 'mobile'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'macos', 'desktop'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'windows', 'desktop'],
    ['Mozilla/5.0 (X11; Linux x86_64)', 'web', 'web']
  ] as const)('recommends the right app for %s', (userAgent, platform, client) => {
    expect(detectPlatform(userAgent)).toBe(platform)
    expect(clientForPlatform(detectPlatform(userAgent))).toBe(client)
  })

  it('covers web, desktop, mobile and the extension, and only the web app is live', () => {
    expect(CLIENTS.map(client => client.id)).toEqual(['web', 'desktop', 'mobile', 'extension'])
    const live = CLIENTS.flatMap(client => client.downloads).filter(download => download.href)
    expect(live.map(download => download.platform)).toEqual(['web'])
  })
})

describe('contact', () => {
  const valid = {
    name: 'Alex',
    email: 'alex@example.test',
    topic: 'support',
    message: 'The upload stops at 80 percent.'
  } as const

  it('accepts a complete message', () => {
    expect(validateContact(valid)).toEqual([])
  })

  it('reports each field that is missing or malformed', () => {
    expect(validateContact({ ...valid, name: '  ', email: 'alex@', message: 'short' })).toEqual([
      'name',
      'email',
      'message'
    ])
  })

  it('builds a mailto link that carries the topic, the message and the reply address', () => {
    const link = new URL(contactMailto({ ...valid, name: ' Alex ' }, 'Product help'))
    expect(link.protocol).toBe('mailto:')
    expect(link.pathname).toBe(CONTACT_EMAIL)
    expect(link.searchParams.get('subject')).toBe('[Product help] Alex')
    expect(link.searchParams.get('body')).toBe('The upload stops at 80 percent.\n\nAlex\nalex@example.test')
  })
})
