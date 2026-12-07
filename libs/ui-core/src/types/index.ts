export const ThemeMode = {
  SYSTEM: 'system',
  LIGHT: 'light',
  DARK: 'dark'
} as const

export const DEFAULT_BREAKPOINTS = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1536
} as const

export type ThemeMode = (typeof ThemeMode)[keyof typeof ThemeMode]

// OKLCH color variable (with optional opacity)
export type ColorVariable = readonly [number, number, number] | readonly [number, number, number, number]

export interface ThemeConfig {
  mode: ThemeMode
}

export interface ThemeColorsVariables {
  background: ColorVariable
  foreground: ColorVariable
  card: ColorVariable
  'card-foreground': ColorVariable
  popover: ColorVariable
  'popover-foreground': ColorVariable
  primary: ColorVariable
  'primary-foreground': ColorVariable
  secondary: ColorVariable
  'secondary-foreground': ColorVariable
  muted: ColorVariable
  'muted-foreground': ColorVariable
  accent: ColorVariable
  'accent-foreground': ColorVariable
  success: ColorVariable
  'success-foreground': ColorVariable
  destructive: ColorVariable
  'destructive-foreground': ColorVariable
  border: ColorVariable
  input: ColorVariable
  ring: ColorVariable
  'chart-1': ColorVariable
  'chart-2': ColorVariable
  'chart-3': ColorVariable
  'chart-4': ColorVariable
  'chart-5': ColorVariable
  sidebar: ColorVariable
  'sidebar-foreground': ColorVariable
  'sidebar-primary': ColorVariable
  'sidebar-primary-foreground': ColorVariable
  'sidebar-accent': ColorVariable
  'sidebar-accent-foreground': ColorVariable
  'sidebar-border': ColorVariable
  'sidebar-ring': ColorVariable
  /** Wallpaper tints behind the glass (page background only). */
  'wall-1': ColorVariable
  'wall-2': ColorVariable
  'wall-3': ColorVariable
  /** Liquid glass materials. */
  glass: ColorVariable
  'glass-strong': ColorVariable
  'glass-thin': ColorVariable
  'glass-border': ColorVariable
  'glass-highlight': ColorVariable
}

export interface ThemeColors {
  [ThemeMode.LIGHT]: ThemeColorsVariables
  [ThemeMode.DARK]: ThemeColorsVariables
}
