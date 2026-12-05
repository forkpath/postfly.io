import type { ColorVariable, ThemeColors, ThemeColorsVariables } from '../../../types'

import { ThemeMode } from '../../../types'

/**
 * Liquid glass themes (Postfly design system, 2026-12).
 *
 * Every glass theme shares the same warm neutral material and only changes the
 * accent (primary / ring / charts) and the three wallpaper tints. Surfaces such as
 * card, popover and sidebar are translucent; pair them with the `glass*` utilities
 * (web) or `GlassView` (native) so they blur what is behind them.
 */
export interface GlassAccent {
  /** Accent on the light material, with its foreground. */
  light: { primary: ColorVariable; foreground: ColorVariable; wall: [ColorVariable, ColorVariable, ColorVariable] }
  /** Accent on the dark material, with its foreground. */
  dark: { primary: ColorVariable; foreground: ColorVariable; wall: [ColorVariable, ColorVariable, ColorVariable] }
  /** Five chart colours shared by both modes, accent first. */
  charts: [ColorVariable, ColorVariable, ColorVariable, ColorVariable, ColorVariable]
}

const LIGHT = {
  background: [0.9455, 0.0067, 97.35],
  foreground: [0.2228, 0.0082, 128.88],
  glass: [1, 0, 0, 0.5],
  glassStrong: [1, 0, 0, 0.74],
  fill: [0.2392, 0.0115, 122.28, 0.055],
  mutedForeground: [0.5063, 0.0111, 119.79],
  hairline: [0.2392, 0.0115, 122.28, 0.08],
  input: [0.2392, 0.0115, 122.28, 0.1],
  navActive: [1, 0, 0, 0.75]
} as const

const DARK = {
  background: [0.1479, 0.0027, 145.44],
  foreground: [0.9603, 0.008, 98.88],
  glass: [1, 0, 0, 0.06],
  glassStrong: [0.2371, 0.0058, 121.89, 0.72],
  fill: [1, 0, 0, 0.07],
  mutedForeground: [0.711, 0.0101, 100.05],
  hairline: [1, 0, 0, 0.08],
  input: [1, 0, 0, 0.12],
  navActive: [1, 0, 0, 0.1]
} as const

const SEMANTIC = {
  [ThemeMode.LIGHT]: {
    destructive: [0.577, 0.245, 27.325],
    'destructive-foreground': [0.985, 0.002, 247.839],
    success: [0.527, 0.137, 150.069],
    'success-foreground': [0.985, 0, 0]
  },
  [ThemeMode.DARK]: {
    destructive: [0.704, 0.191, 22.216],
    'destructive-foreground': [0.985, 0.002, 247.839],
    success: [0.792, 0.209, 151.711],
    'success-foreground': [0.2228, 0.0082, 128.88]
  }
} as const

const createMode = (
  mode: typeof ThemeMode.LIGHT | typeof ThemeMode.DARK,
  accent: GlassAccent
): ThemeColorsVariables => {
  const n = mode === ThemeMode.LIGHT ? LIGHT : DARK
  const a = mode === ThemeMode.LIGHT ? accent.light : accent.dark

  return {
    background: n.background,
    foreground: n.foreground,
    card: n.glass,
    'card-foreground': n.foreground,
    popover: n.glassStrong,
    'popover-foreground': n.foreground,
    primary: a.primary,
    'primary-foreground': a.foreground,
    secondary: n.fill,
    'secondary-foreground': n.foreground,
    muted: n.fill,
    'muted-foreground': n.mutedForeground,
    accent: n.fill,
    'accent-foreground': n.foreground,
    ...SEMANTIC[mode],
    border: n.hairline,
    input: n.input,
    ring: a.primary,
    'chart-1': accent.charts[0],
    'chart-2': accent.charts[1],
    'chart-3': accent.charts[2],
    'chart-4': accent.charts[3],
    'chart-5': accent.charts[4],
    sidebar: n.glass,
    'sidebar-foreground': n.foreground,
    'sidebar-primary': a.primary,
    'sidebar-primary-foreground': a.foreground,
    'sidebar-accent': n.navActive,
    'sidebar-accent-foreground': n.foreground,
    'sidebar-border': n.hairline,
    'sidebar-ring': a.primary,
    'wall-1': a.wall[0],
    'wall-2': a.wall[1],
    'wall-3': a.wall[2]
  }
}

export const createGlassTheme = (accent: GlassAccent): ThemeColors => ({
  [ThemeMode.LIGHT]: createMode(ThemeMode.LIGHT, accent),
  [ThemeMode.DARK]: createMode(ThemeMode.DARK, accent)
})
