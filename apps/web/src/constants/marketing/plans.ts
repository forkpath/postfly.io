/* 套餐数据，来源：PRD 第 11 节「套餐与定价」。金额单位为美元。 */
export const PLAN_IDS = ['free', 'plus', 'pro'] as const
export type PlanId = (typeof PLAN_IDS)[number]
export type BillingPeriod = 'monthly' | 'yearly'

export interface Plan {
  id: PlanId
  monthly: number
  yearly: number
  featured: boolean
}

export const PLANS: readonly Plan[] = [
  { id: 'free', monthly: 0, yearly: 0, featured: false },
  { id: 'plus', monthly: 6, yearly: 60, featured: true },
  { id: 'pro', monthly: 15, yearly: 150, featured: false }
]

export const HIGHLIGHT_IDS = ['a', 'b', 'c', 'd', 'e', 'f'] as const

/* 页面上展示的「每月」价格：年付按 12 个月折算。 */
export function monthlyPrice(plan: Plan, period: BillingPeriod): number {
  return period === 'monthly' ? plan.monthly : plan.yearly / 12
}

export function formatPrice(amount: number): string {
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`
}

/* 年付相对月付一年省下的金额。 */
export function yearlySaving(plan: Plan): number {
  return plan.monthly * 12 - plan.yearly
}

/* 对比表的一格：true / false 显示勾叉，'text' 读取翻译 site.pricing.compare.values.<row>.<plan>。 */
export type CompareCell = boolean | 'text'

export interface CompareRow {
  id: string
  cells: Record<PlanId, CompareCell>
}

export interface CompareGroup {
  id: string
  rows: readonly CompareRow[]
}

const text: Record<PlanId, CompareCell> = { free: 'text', plus: 'text', pro: 'text' }
const all: Record<PlanId, CompareCell> = { free: true, plus: true, pro: true }
const paid: Record<PlanId, CompareCell> = { free: false, plus: true, pro: true }
const proOnly: Record<PlanId, CompareCell> = { free: false, plus: false, pro: true }

export const COMPARE_GROUPS: readonly CompareGroup[] = [
  {
    id: 'library',
    rows: [
      { id: 'storage', cells: text },
      { id: 'fileSize', cells: text },
      { id: 'apps', cells: all },
      { id: 'organize', cells: all }
    ]
  },
  {
    id: 'ai',
    rows: [
      { id: 'credits', cells: text },
      { id: 'creditPacks', cells: paid },
      { id: 'models', cells: all }
    ]
  },
  {
    id: 'publish',
    rows: [
      { id: 'channels', cells: text },
      { id: 'workflows', cells: text },
      { id: 'runs', cells: text },
      { id: 'approval', cells: all }
    ]
  },
  {
    id: 'radar',
    rows: [
      { id: 'sources', cells: text },
      { id: 'interval', cells: text },
      { id: 'xReads', cells: text },
      { id: 'byok', cells: proOnly }
    ]
  },
  {
    id: 'collab',
    rows: [
      { id: 'editing', cells: text },
      { id: 'collaborators', cells: text },
      { id: 'history', cells: text }
    ]
  },
  {
    id: 'processing',
    rows: [
      { id: 'tools', cells: text },
      { id: 'export', cells: text },
      { id: 'queue', cells: text },
      { id: 'watermark', cells: text }
    ]
  },
  {
    id: 'extras',
    rows: [
      { id: 'team', cells: proOnly },
      { id: 'api', cells: text },
      { id: 'support', cells: text }
    ]
  }
]
