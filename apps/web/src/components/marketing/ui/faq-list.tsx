import { useId, useState } from 'react'

import { ChevronDown } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'

import { cn } from '@libs/ui-core'

export interface FaqListItem {
  id: string
  question: string
  answer: string
}

/* 手风琴问答列表，同一时间只展开一项 */
export function FaqList({ items, className }: { items: readonly FaqListItem[]; className?: string }) {
  const [open, setOpen] = useState<string | null>(items[0]?.id ?? null)
  const base = useId()
  return (
    <ul className={cn('flex flex-col gap-3', className)}>
      {items.map(item => {
        const expanded = open === item.id
        return (
          <li key={item.id} className="glass rounded-lg">
            <h3>
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={`${base}-${item.id}`}
                onClick={() => setOpen(expanded ? null : item.id)}
                className="flex w-full cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left text-[15px] font-semibold md:px-6"
              >
                {item.question}
                <ChevronDown
                  className={cn(
                    'text-muted-foreground size-4 shrink-0 transition-transform duration-200',
                    expanded && 'rotate-180'
                  )}
                  aria-hidden
                />
              </button>
            </h3>
            <AnimatePresence initial={false}>
              {expanded && (
                <motion.div
                  id={`${base}-${item.id}`}
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2, ease: [0.2, 0, 0, 1] }}
                  className="overflow-hidden"
                >
                  <p className="text-muted-foreground px-5 pb-5 text-[15px] leading-relaxed md:px-6">{item.answer}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </li>
        )
      })}
    </ul>
  )
}
