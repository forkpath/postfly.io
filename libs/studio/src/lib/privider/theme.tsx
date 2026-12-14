import type { ThemeMode } from '@libs/ui-core'

import { memo, useCallback, useMemo } from 'react'

import { ThemeProvider as NextThemeProvider, useTheme as useNextTheme } from 'next-themes'

import { appConfig } from '../../config/app'

// ============================================================================
// Types
// ============================================================================

interface ThemeContextValue {
  /** 当前主题模式 (light/dark/system) */
  mode: ThemeMode
  /** 实际应用的模式 (light/dark)，system 会被解析为实际值 */
  resolvedMode: 'light' | 'dark'
  /** 设置主题模式 */
  setMode: (mode: ThemeMode) => void
  /** 切换 light/dark 模式 */
  toggleMode: () => void
}

interface ThemeProviderProps {
  readonly children: React.ReactNode
}

// ============================================================================
// Provider
// ============================================================================

/**
 * 明暗模式由 next-themes 在 <html> 上写入 `light` / `dark` class。
 * 设计系统只有一套配色（液态玻璃 · 苔原绿），不再支持切换主题色。
 */
export const ThemeProvider = memo<ThemeProviderProps>(({ children }) => {
  return (
    <NextThemeProvider
      attribute="class"
      defaultTheme={appConfig.theme.mode}
      storageKey="theme-mode"
      enableSystem
      disableTransitionOnChange
    >
      {children}
    </NextThemeProvider>
  )
})

ThemeProvider.displayName = 'ThemeProvider'

// ============================================================================
// Hook
// ============================================================================

/**
 * 获取当前主题模式和控制方法
 *
 * @example
 * ```tsx
 * const { mode, resolvedMode, setMode, toggleMode } = useTheme()
 *
 * <Button onClick={toggleMode}>{resolvedMode === 'dark' ? <Icons.Moon /> : <Icons.Sun />}</Button>
 * ```
 */
export function useTheme(): ThemeContextValue {
  const { theme, setTheme, resolvedTheme } = useNextTheme()

  const mode = (theme ?? 'system') as ThemeMode
  const resolvedMode = (resolvedTheme ?? 'light') as 'light' | 'dark'

  const setMode = useCallback(
    (newMode: ThemeMode) => {
      setTheme(newMode)
    },
    [setTheme]
  )

  const toggleMode = useCallback(() => {
    setTheme(resolvedMode === 'dark' ? 'light' : 'dark')
  }, [resolvedMode, setTheme])

  return useMemo(
    () => ({
      mode,
      resolvedMode,
      setMode,
      toggleMode
    }),
    [mode, resolvedMode, setMode, toggleMode]
  )
}
