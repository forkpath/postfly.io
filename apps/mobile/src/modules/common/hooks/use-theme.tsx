import type { ThemeConfig } from '@libs/ui-core'

import { useCallback, useEffect, useMemo } from 'react'

import AsyncStorage from '@react-native-async-storage/async-storage'
import { useColorScheme } from 'react-native'
import { Uniwind } from 'uniwind'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

import { logger } from '@libs/common'
import { captureException } from '@libs/monitoring-native'
import { ThemeMode } from '@libs/ui-core'

import { appConfig } from '~/config/app'

const useThemeConfig = create<{
  config: ThemeConfig
  setConfig: (config: ThemeConfig) => void
}>()(
  persist(
    set => ({
      config: appConfig.theme,
      setConfig: config => set({ config })
    }),
    {
      name: 'theme-config',
      storage: createJSONStorage(() => AsyncStorage)
    }
  )
)

export const useTheme = () => {
  const colorScheme = useColorScheme()
  const { config, setConfig } = useThemeConfig()

  const isDark = useMemo(
    () => config.mode === ThemeMode.DARK || (config.mode === ThemeMode.SYSTEM && colorScheme === ThemeMode.DARK),
    [config.mode, colorScheme]
  )

  const resolvedTheme = useMemo(() => (isDark ? ThemeMode.DARK : ThemeMode.LIGHT), [isDark])

  const updateTheme = useCallback(() => {
    if (!config) {
      return
    }

    try {
      Uniwind.setTheme(config.mode)
    } catch (error) {
      logger.error(error)
      captureException(error)
    }
  }, [config])

  useEffect(() => {
    updateTheme()
  }, [updateTheme])

  return {
    config,
    setConfig,
    resolvedTheme
  }
}
