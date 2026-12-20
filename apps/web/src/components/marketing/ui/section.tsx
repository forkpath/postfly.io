import type { ReactNode } from 'react'

import { cn } from '@libs/ui-core'

import { Reveal } from './reveal'

/* 页面区块：统一的最大宽度与上下留白 */
export function Section({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={cn('mx-auto w-full max-w-6xl scroll-mt-28 px-5 py-20 md:px-8 md:py-28', className)}>
      {children}
    </section>
  )
}

/* 区块标题组：小标签 + 标题 + 说明 */
export function SectionHeading({
  eyebrow,
  title,
  subtitle,
  align = 'center',
  as: Heading = 'h2',
  className
}: {
  eyebrow?: string
  title: string
  subtitle?: string
  align?: 'center' | 'left'
  as?: 'h1' | 'h2'
  className?: string
}) {
  return (
    <Reveal
      className={cn(
        'flex max-w-2xl flex-col gap-4',
        align === 'center' && 'mx-auto items-center text-center',
        className
      )}
    >
      {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
      <Heading className="text-3xl font-bold tracking-tight text-balance md:text-[44px] md:leading-[1.08]">
        {title}
      </Heading>
      {subtitle && <p className="text-muted-foreground text-base leading-relaxed text-pretty md:text-lg">{subtitle}</p>}
    </Reveal>
  )
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'glass-thin text-primary inline-flex w-fit items-center gap-2 rounded-full px-3.5 py-1 text-xs font-semibold tracking-wide',
        className
      )}
    >
      <span className="bg-primary size-1.5 rounded-full" aria-hidden />
      {children}
    </span>
  )
}
