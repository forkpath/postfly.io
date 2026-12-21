import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'

import HeroScene from './hero/hero-scene'
import { Navbar } from './layout/navbar'
import { PricingPage } from './pricing/pricing-page'
import { ContactPage } from './support/contact-page'
import { FaqPage } from './support/faq-page'

// 文案取自真实的英文翻译文件；路由 Link 换成普通链接，只验证去向。
vi.mock('react-i18next', async () => (await import('./test-support')).i18nextMock)
vi.mock('@tanstack/react-router', async () => (await import('./test-support')).routerMock)
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn() }) }))

// jsdom 没有 IntersectionObserver；「进入视口再显示」的区块在测试里视为已进入视口。
beforeAll(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        this.callback(
          [{ isIntersecting: true, target } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver
        )
      }
      unobserve() {
        /* 测试里无需取消观察 */
      }
      disconnect() {
        /* 同上 */
      }
    }
  )
})

describe('Navbar', () => {
  it('links to Pricing and Download and opens the mobile menu with both Support pages', () => {
    render(<Navbar />)
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Pricing' }).getAttribute('href')).toBe('/pricing')
    expect(within(nav).getByRole('link', { name: 'Download' }).getAttribute('href')).toBe('/download')
    expect(within(nav).getByRole('button', { name: 'Support' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = document.getElementById('marketing-mobile-menu')
    if (!menu) throw new Error('mobile menu did not open')
    expect(within(menu).getByRole('link', { name: 'FAQ' }).getAttribute('href')).toBe('/support/faq')
    expect(within(menu).getByRole('link', { name: 'Contact us' }).getAttribute('href')).toBe('/support/contact')
    expect(screen.getByRole('button', { name: 'Close menu' }).getAttribute('aria-expanded')).toBe('true')
  })
})

describe('PricingPage', () => {
  it('starts on yearly prices and switches every plan to monthly', () => {
    render(<PricingPage />)
    expect(screen.getByRole('heading', { level: 1, name: 'A plan for every stage of growth' })).toBeTruthy()
    expect(screen.getByTestId('price-free').textContent).toBe('$0')
    expect(screen.getByTestId('price-plus').textContent).toBe('$5')
    expect(screen.getByTestId('price-pro').textContent).toBe('$12.50')
    expect(within(screen.getByTestId('plan-plus')).getByText('$60 billed yearly')).toBeTruthy()

    fireEvent.click(screen.getByRole('radio', { name: 'Monthly' }))
    expect(screen.getByTestId('price-plus').textContent).toBe('$6')
    expect(screen.getByTestId('price-pro').textContent).toBe('$15')
    expect(within(screen.getByTestId('plan-pro')).getByText('Billed monthly')).toBeTruthy()
    expect(within(screen.getByTestId('plan-free')).getByText('Free forever')).toBeTruthy()
  })

  it('compares the three plans row by row', () => {
    render(<PricingPage />)
    const table = screen.getByRole('table', { name: 'Compare plans in detail' })
    const row = (name: string) => {
      const header = within(table).getByRole('rowheader', { name })
      return within(header.closest('tr') as HTMLElement)
        .getAllByRole('cell')
        .map(cell => cell.textContent)
    }
    expect(row('Storage')).toEqual(['5 GB', '100 GB', '1 TB'])
    expect(row('Fastest check')).toEqual(['30 minutes', '5 minutes', '1 minute'])
    expect(row('Use your own X developer key')).toEqual(['Not included', 'Not included', 'Included'])
    expect(row('Extra credit packs')).toEqual(['Not included', 'Included', 'Included'])
  })
})

describe('FaqPage', () => {
  it('filters by category and by search, and says so when nothing matches', () => {
    render(<FaqPage />)
    expect(screen.getByRole('button', { name: 'What is Postfly?' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Plans and billing' }))
    expect(screen.queryByRole('button', { name: 'What is Postfly?' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Can I cancel at any time?' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search questions' }), { target: { value: 'xiaohongshu' } })
    expect(screen.getByRole('button', { name: 'How does publishing to Xiaohongshu work?' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Can I cancel at any time?' })).toBeNull()

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search questions' }), { target: { value: 'zzzz' } })
    expect(screen.getByRole('status').textContent).toBe('No question matches that search.')
  })

  it('opens one answer at a time', () => {
    render(<FaqPage />)
    const first = screen.getByRole('button', { name: 'What is Postfly?' })
    const second = screen.getByRole('button', { name: 'Who is Postfly for?' })
    expect(first.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(second)
    expect(second.getAttribute('aria-expanded')).toBe('true')
    expect(first.getAttribute('aria-expanded')).toBe('false')
  })
})

describe('ContactPage', () => {
  it('points out invalid fields and sends nothing', () => {
    const navigate = vi.fn()
    render(<ContactPage navigate={navigate} />)
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))
    expect(navigate).not.toHaveBeenCalled()
    expect(screen.getByText('Please enter your name.')).toBeTruthy()
    expect(screen.getByText('Please enter a valid email address.')).toBeTruthy()
    expect(screen.getByText('Please write at least 10 characters.')).toBeTruthy()
    expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true')
  })

  it('hands a complete message to the mail app with the chosen topic', () => {
    const navigate = vi.fn()
    render(<ContactPage navigate={navigate} />)
    fireEvent.change(screen.getByLabelText('Your name'), { target: { value: 'Alex' } })
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'alex@example.test' } })
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Tell me about team workspaces.' } })
    fireEvent.click(screen.getByRole('button', { name: /Teams and plans/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }))

    expect(navigate).toHaveBeenCalledTimes(1)
    const link = new URL(navigate.mock.calls[0]?.[0] as string)
    expect(link.protocol).toBe('mailto:')
    expect(link.searchParams.get('subject')).toBe('[Teams and plans] Alex')
    expect(link.searchParams.get('body')).toContain('Tell me about team workspaces.')
    expect(screen.getByRole('status').textContent).toContain('Your email app should now be open')
  })
})

describe('HeroScene', () => {
  it('reports that the 3D scene is unavailable when the browser has no WebGL', () => {
    // jsdom 没有 WebGL：与真实浏览器禁用 WebGL 时走同一条路径。
    const onUnavailable = vi.fn()
    render(<HeroScene onUnavailable={onUnavailable} />)
    expect(onUnavailable).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('img', { name: /saved items stream into Postfly/ })).toBeTruthy()
  })
})
