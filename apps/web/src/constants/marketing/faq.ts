/* 常见问题的分类与条目 id；问答文案在翻译 site.faq.items.<id> 下。 */
export const FAQ_CATEGORIES = [
  { id: 'general', items: ['what', 'who', 'platforms', 'languages'] },
  { id: 'collect', items: ['sources', 'share', 'formats', 'tracking'] },
  { id: 'create', items: ['models', 'credits', 'originals', 'collab'] },
  { id: 'publish', items: ['channels', 'xhs', 'replies', 'approval'] },
  { id: 'billing', items: ['freePlan', 'cancel', 'yearly', 'overLimit', 'payment'] },
  { id: 'privacy', items: ['security', 'training', 'export'] }
] as const

export type FaqCategoryId = (typeof FAQ_CATEGORIES)[number]['id']

export const HOME_FAQ_IDS = ['what', 'platforms', 'xhs', 'models', 'freePlan'] as const
export const PRICING_FAQ_IDS = ['freePlan', 'credits', 'yearly', 'cancel', 'overLimit', 'payment'] as const

export interface FaqEntry {
  id: string
  category: FaqCategoryId
  question: string
  answer: string
}

/* 按分类和关键词筛选；关键词对问题和答案做不区分大小写的包含匹配。 */
export function filterFaq(entries: readonly FaqEntry[], category: FaqCategoryId | 'all', query: string): FaqEntry[] {
  const needle = query.trim().toLowerCase()
  return entries.filter(entry => {
    if (category !== 'all' && entry.category !== category) return false
    if (!needle) return true
    return entry.question.toLowerCase().includes(needle) || entry.answer.toLowerCase().includes(needle)
  })
}
