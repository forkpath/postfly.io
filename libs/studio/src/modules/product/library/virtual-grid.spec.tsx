import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { VirtualGrid, virtualWindow } from './virtual-grid'

afterEach(cleanup)

describe('@m1.1 P-4.1 virtualWindow', () => {
  const base = { count: 10_000, columns: 5, rowHeight: 220, viewport: 700, overscan: 2 }

  it('draws everything while sizes are unknown', () => {
    expect(virtualWindow({ ...base, rowHeight: 0, offset: 0 })).toEqual({ start: 0, end: 10_000, before: 0, after: 0 })
    expect(virtualWindow({ ...base, viewport: 0, offset: 0 })).toEqual({ start: 0, end: 10_000, before: 0, after: 0 })
    expect(virtualWindow({ ...base, count: 0, offset: 0 })).toEqual({ start: 0, end: 0, before: 0, after: 0 })
  })

  it('draws the rows on screen plus a margin, and reserves the height of the rest', () => {
    // At the top, 120 px below the scroll container's edge: rows 0..2 are visible, two more are kept ready.
    const top = virtualWindow({ ...base, offset: 120 })
    expect(top).toEqual({ start: 0, end: 25, before: 0, after: (2000 - 5) * 220 })

    // Scrolled 100 rows down: rows 100..103 are visible.
    const middle = virtualWindow({ ...base, offset: -100 * 220 })
    expect(middle).toEqual({ start: 98 * 5, end: 106 * 5, before: 98 * 220, after: (2000 - 106) * 220 })
    // Whatever the position, the spacers and the drawn rows add up to the full height.
    for (const view of [top, middle]) {
      expect(view.before + ((view.end - view.start) / 5) * 220 + view.after).toBe(2000 * 220)
    }
  })

  it('stops at the last, partly filled row', () => {
    const end = virtualWindow({ ...base, count: 9_998, offset: -1999 * 220 })
    expect(end).toEqual({ start: 1997 * 5, end: 9_998, before: 1997 * 220, after: 0 })
  })

  it('keeps a row drawn when the list is far outside the viewport, so it can still be measured', () => {
    // Far below the viewport (tall content above the list).
    expect(virtualWindow({ ...base, offset: 50_000 })).toMatchObject({ start: 0, end: 5 })
    // Scrolled past its end.
    const past = virtualWindow({ ...base, count: 50, offset: -100_000 })
    expect(past.end).toBe(50)
    expect(past.start).toBeLessThan(50)
  })

  it('handles a single column the same way', () => {
    expect(
      virtualWindow({ count: 1000, columns: 1, rowHeight: 72, offset: -7200, viewport: 720, overscan: 4 })
    ).toEqual({
      start: 96,
      end: 114,
      before: 96 * 72,
      after: (1000 - 114) * 72
    })
  })
})

describe('VirtualGrid', () => {
  it('renders every item where nothing can be measured, in order, under stable keys', () => {
    const items = Array.from({ length: 30 }, (_, index) => ({ id: `id-${index}`, name: `Item ${index}` }))
    render(
      <VirtualGrid items={items} itemKey={item => item.id} className="grid" data-testid="grid">
        {item => <span>{item.name}</span>}
      </VirtualGrid>
    )
    const grid = screen.getByTestId('grid')
    expect(grid.dataset['total']).toBe('30')
    expect(grid.querySelectorAll('li')).toHaveLength(30)
    expect(grid.firstElementChild?.textContent).toBe('Item 0')
    expect(grid.lastElementChild?.textContent).toBe('Item 29')
    expect(grid.getAttribute('style')).toBeNull()
  })
})
