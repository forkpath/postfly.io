import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AboutPane } from './about-pane'

vi.mock('@libs/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../../config/app', () => ({ appConfig: { name: 'Postfly', url: 'https://postfly.example' } }))

afterEach(cleanup)

describe('About pane', () => {
  it('names the product once beside its version, with no slogan or copyright line (D-072)', () => {
    const { container } = render(<AboutPane version="1.4.0" />)
    expect(container.textContent?.match(/Postfly/g)).toHaveLength(1)
    expect(screen.getByTestId('settings-about-version').textContent).toBe('1.4.0')
    expect(container.textContent).not.toContain('tagline')
    expect(container.textContent).not.toContain('©')
  })

  it('says the web app is always current and links to the public site', () => {
    render(<AboutPane />)
    expect(screen.getByTestId('settings-about-version').textContent).toBe('product:settings.about.web')
    const links = screen.getAllByRole('link').map(link => link.getAttribute('href'))
    expect(links).toEqual([
      'https://postfly.example/',
      'https://postfly.example/support/faq',
      'https://postfly.example/support/contact'
    ])
  })
})
