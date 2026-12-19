import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { PopupVideoSitesContent } from '~/modules/capture/popup-video-sites'

vi.mock('@libs/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } })
}))

describe("@m1.3 C-1.4 the popup's video sites", () => {
  it('@m1.3 A7 is not there at all while no site is switched on', () => {
    const { container } = render(<PopupVideoSitesContent sites={[]} />)
    expect(container.innerHTML).toBe('')
  })

  it("lists the sites that are on, and asks for the browser's permission site by site", () => {
    const onAllow = vi.fn()
    render(
      <PopupVideoSitesContent
        sites={[
          { site: 'youtube', allowed: true },
          { site: 'bilibili', allowed: false }
        ]}
        onAllow={onAllow}
      />
    )
    expect(screen.getByTestId('popup-video-site-youtube').textContent).toContain('YouTube')
    expect(screen.queryByTestId('popup-video-allowed-youtube')).not.toBeNull()
    expect(screen.queryByTestId('popup-video-allow-youtube')).toBeNull()
    expect(screen.queryByTestId('popup-video-site-x')).toBeNull()

    fireEvent.click(screen.getByTestId('popup-video-allow-bilibili'))
    expect(onAllow).toHaveBeenCalledWith('bilibili')
    expect(screen.queryByTestId('popup-video-refused')).toBeNull()
  })

  it('says so when the browser did not allow the site, and holds the buttons while it is asking', () => {
    render(<PopupVideoSitesContent sites={[{ site: 'x', allowed: false }]} refused="x" asking />)
    expect(screen.getByTestId('popup-video-refused').getAttribute('role')).toBe('alert')
    expect((screen.getByTestId('popup-video-allow-x') as HTMLButtonElement).disabled).toBe(true)
  })
})
