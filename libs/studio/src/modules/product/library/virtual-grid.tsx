import type { ReactNode } from 'react'

import { useLayoutEffect, useRef, useState } from 'react'

/** 视口上下各多画这么多行，快速滚动时不露白。 */
export const VIRTUAL_OVERSCAN_ROWS = 4

export interface VirtualWindow {
  /** 第一个要画的条目下标。 */
  start: number
  /** 最后一个要画的条目之后的下标。 */
  end: number
  /** 画出来的条目之前、之后各留多少像素的空白，撑出完整的滚动高度。 */
  before: number
  after: number
}

export interface VirtualMetrics {
  count: number
  columns: number
  /** 一行的高度，含行间距。0 表示还没量到。 */
  rowHeight: number
  /** 列表顶边在滚动容器里的位置减去当前滚动量：负数表示列表顶部已经滚出视口。 */
  offset: number
  viewport: number
  overscan?: number
}

/** 只算，不碰 DOM：给定尺寸和滚动位置，哪些条目需要画出来。量不到尺寸时全部画出。 */
export function virtualWindow({
  count,
  columns,
  rowHeight,
  offset,
  viewport,
  overscan = VIRTUAL_OVERSCAN_ROWS
}: VirtualMetrics): VirtualWindow {
  if (count === 0 || columns < 1 || rowHeight <= 0 || viewport <= 0)
    return { start: 0, end: count, before: 0, after: 0 }
  const rows = Math.ceil(count / columns)
  const first = Math.max(0, Math.floor(-offset / rowHeight) - overscan)
  const last = Math.min(rows, Math.ceil((viewport - offset) / rowHeight) + overscan)
  // 列表整个在视口之外（例如上方有很高的内容）时，至少保留开头几行，尺寸才量得到。
  const from = Math.min(first, Math.max(0, rows - 1))
  const to = Math.max(last, Math.min(rows, from + 1))
  return {
    start: from * columns,
    end: Math.min(count, to * columns),
    before: from * rowHeight,
    after: Math.max(0, (rows - to) * rowHeight)
  }
}

function scrollParent(node: HTMLElement): HTMLElement | null {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY
    if (overflow === 'auto' || overflow === 'scroll') return parent
  }
  return null
}

export interface VirtualGridProps<T> {
  items: readonly T[]
  itemKey(item: T): string
  children(item: T): ReactNode
  /** 列表本身的样式：网格（列数由 CSS 决定）或单列。 */
  className: string
  'data-testid'?: string
}

/**
 * 只把视口附近的条目放进 DOM 的列表。列数和行高都从实际渲染结果里量，所以布局仍然完全由 CSS 决定；
 * 量不到尺寸的环境（服务端渲染、单元测试）里退回成全部渲染。
 */
export function VirtualGrid<T>({ items, itemKey, children, className, ...rest }: VirtualGridProps<T>) {
  const list = useRef<HTMLUListElement>(null)
  const [metrics, setMetrics] = useState({ columns: 1, rowHeight: 0, offset: 0, viewport: 0 })

  // 每次渲染后都量一遍：数值没变就不更新状态，不会循环。
  useLayoutEffect(() => {
    const node = list.current
    if (!node) return
    const parent = scrollParent(node)
    let frame = 0
    const measure = () => {
      frame = 0
      const first = node.firstElementChild as HTMLElement | null
      const style = getComputedStyle(node)
      const columns =
        style.display === 'grid' ? Math.max(1, style.gridTemplateColumns.split(' ').filter(Boolean).length) : 1
      const gap = Number.parseFloat(style.rowGap) || 0
      const height = first?.getBoundingClientRect().height ?? 0
      const bounds = node.getBoundingClientRect()
      const top = parent ? parent.getBoundingClientRect().top : 0
      const next = {
        columns,
        rowHeight: height > 0 ? height + gap : 0,
        // 列表顶边相对滚动容器顶边的位置；上方留的空白算在列表里面，所以这也是第 0 行的位置。
        offset: bounds.top - top,
        viewport: parent ? parent.clientHeight : window.innerHeight
      }
      setMetrics(current =>
        current.columns === next.columns &&
        current.rowHeight === next.rowHeight &&
        current.viewport === next.viewport &&
        // 滚动量只在跨过半行时才值得重新计算窗口。
        Math.abs(current.offset - next.offset) < Math.max(1, next.rowHeight / 2)
          ? current
          : next
      )
    }
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(measure)
    }
    measure()
    const target: HTMLElement | Window = parent ?? window
    target.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    observer?.observe(node)
    if (parent) observer?.observe(parent)
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame)
      target.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      observer?.disconnect()
    }
  })

  const view = virtualWindow({ count: items.length, ...metrics })
  return (
    <ul
      ref={list}
      className={className}
      style={view.before || view.after ? { paddingTop: view.before, paddingBottom: view.after } : undefined}
      data-total={items.length}
      {...rest}
    >
      {items.slice(view.start, view.end).map(item => (
        <li key={itemKey(item)}>{children(item)}</li>
      ))}
    </ul>
  )
}
