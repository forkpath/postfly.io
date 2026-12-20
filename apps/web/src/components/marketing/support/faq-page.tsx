import type { FaqCategoryId, FaqEntry } from '~/constants/marketing/faq'

import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'

import { ArrowRight, Search } from 'lucide-react'

import { Button, cn } from '@libs/ui-web'

import { FaqList } from '~/components/marketing/ui/faq-list'
import { Section, SectionHeading } from '~/components/marketing/ui/section'
import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'
import { FAQ_CATEGORIES, filterFaq } from '~/constants/marketing/faq'
import { marketingPaths } from '~/constants/marketing/site'

/* 常见问题页：按分类筛选，支持关键词搜索 */
export function FaqPage() {
  const { t, i18n } = useSiteTranslation()
  const [category, setCategory] = useState<FaqCategoryId | 'all'>('all')
  const [query, setQuery] = useState('')

  const entries = useMemo<FaqEntry[]>(
    () =>
      FAQ_CATEGORIES.flatMap(group =>
        group.items.map(id => ({
          id,
          category: group.id,
          question: t(`faq.items.${id}.q`),
          answer: t(`faq.items.${id}.a`)
        }))
      ),
    // 语言切换后重新取文案
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, i18n.language]
  )
  const visible = filterFaq(entries, category, query)
  const chips: readonly (FaqCategoryId | 'all')[] = ['all', ...FAQ_CATEGORIES.map(group => group.id)]

  return (
    <>
      <Section className="max-w-3xl pt-36 pb-16 md:pt-44">
        <SectionHeading as="h1" eyebrow={t('faq.eyebrow')} title={t('faq.title')} subtitle={t('faq.subtitle')} />

        <label className="glass mt-10 flex h-12 items-center gap-3 rounded-full px-5">
          <Search className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <span className="sr-only">{t('faq.search')}</span>
          <input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder={t('faq.search')}
            className="placeholder:text-muted-foreground h-full flex-1 bg-transparent text-[15px] outline-none"
          />
        </label>

        <div role="group" aria-label={t('faq.title')} className="mt-5 flex flex-wrap gap-2">
          {chips.map(chip => (
            <button
              key={chip}
              type="button"
              aria-pressed={chip === category}
              onClick={() => setCategory(chip)}
              className={cn(
                'cursor-pointer rounded-full px-4 py-1.5 text-sm font-semibold transition-colors',
                chip === category
                  ? 'bg-primary text-primary-foreground shadow-primary-glow'
                  : 'glass-thin text-muted-foreground hover:text-foreground'
              )}
            >
              {chip === 'all' ? t('faq.all') : t(`faq.categories.${chip}`)}
            </button>
          ))}
        </div>

        {visible.length > 0 ? (
          // key 让筛选结果变化时重新默认展开第一项
          <FaqList key={`${category}-${query}`} items={visible} className="mt-8" />
        ) : (
          <p role="status" className="glass text-muted-foreground mt-8 rounded-lg p-8 text-center text-[15px]">
            {t('faq.empty')}
          </p>
        )}
      </Section>

      <Section className="max-w-3xl pt-0 pb-20 md:pt-0">
        <div className="glass flex flex-col items-start justify-between gap-4 rounded-xl p-8 sm:flex-row sm:items-center">
          <p className="text-lg font-semibold tracking-tight">{t('faq.subtitle')}</p>
          <Button asChild size="lg">
            <Link to={marketingPaths.contact}>
              {t('faq.contactCta')}
              <ArrowRight aria-hidden />
            </Link>
          </Button>
        </div>
      </Section>
    </>
  )
}
