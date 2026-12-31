import type { UpdateState } from '~/shared/updates'

import { useEffect, useState } from 'react'

import { useTranslation } from 'react-i18next'

import { Button } from '@libs/ui-web'

/**
 * The About page's version line in Settings: the installed version, what the updater last found,
 * and a way to look again. Downloading and installing stay in the update dialog, which opens by
 * itself when a new version is found.
 */
export function DesktopVersion() {
  const { t } = useTranslation('common')
  const [state, setState] = useState<UpdateState>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let active = true
    const unsubscribe = window.electronAPI.updates.onStateChange(next => {
      if (active) setState(next)
    })
    void window.electronAPI.updates
      .getState()
      .then(next => {
        if (active) setState(current => current ?? next)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  const check = async () => {
    setFailed(false)
    try {
      setState(await window.electronAPI.updates.check())
    } catch {
      setFailed(true)
    }
  }
  const busy = state?.status === 'checking' || state?.status === 'downloading'

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-foreground" data-testid="desktop-version">
          {t('desktopUpdates.current', { version: state?.currentVersion ?? '—' })}
        </span>
        <span data-testid="desktop-version-status">
          {failed ? t('desktopUpdates.bridgeError') : t(`desktopUpdates.states.${state?.status ?? 'idle'}`)}
        </span>
      </div>
      <Button
        variant="outline"
        size="sm"
        data-testid="desktop-version-check"
        disabled={busy || state?.status === 'unconfigured'}
        onClick={() => void check()}
      >
        {t('desktopUpdates.check')}
      </Button>
    </div>
  )
}
