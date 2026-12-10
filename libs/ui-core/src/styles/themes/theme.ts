import type { ThemeColors, ThemeColorsVariables } from '../../types'

import { ThemeMode } from '../../types'

/**
 * Postfly design system · liquid glass + moss (苔原绿).
 *
 * The single source of the colour tokens. Every key here is a token of the Claude
 * design system "Postfly 设计系统 · 液态玻璃 + 苔原绿", becomes `--<key>` in
 * variables.css and `--color-<key>` (bg-<key>, text-<key> …) in Tailwind.
 * Values are OKLCH: [lightness, chroma, hue, alpha?].
 */

const light: ThemeColorsVariables = {
  background: [0.9455, 0.0067, 97.35],
  foreground: [0.2228, 0.0082, 128.88],
  card: [1, 0, 0, 0.5],
  'card-foreground': [0.2228, 0.0082, 128.88],
  popover: [1, 0, 0, 0.74],
  'popover-foreground': [0.2228, 0.0082, 128.88],
  primary: [0.4878, 0.0701, 125.78],
  'primary-foreground': [1, 0, 0],
  secondary: [0.2392, 0.0115, 122.28, 0.055],
  'secondary-foreground': [0.2228, 0.0082, 128.88],
  muted: [0.2392, 0.0115, 122.28, 0.055],
  'muted-foreground': [0.5063, 0.0111, 119.79],
  accent: [0.2392, 0.0115, 122.28, 0.055],
  'accent-foreground': [0.2228, 0.0082, 128.88],
  destructive: [0.577, 0.245, 27.325],
  'destructive-foreground': [0.985, 0.002, 247.839],
  success: [0.527, 0.137, 150.069],
  'success-foreground': [0.985, 0, 0],
  border: [0.2392, 0.0115, 122.28, 0.08],
  input: [0.2392, 0.0115, 122.28, 0.1],
  ring: [0.4878, 0.0701, 125.78],
  'chart-1': [0.4878, 0.0701, 125.78],
  'chart-2': [0.6583, 0.0883, 120.51],
  'chart-3': [0.7919, 0.0759, 120.55],
  'chart-4': [0.5292, 0.097, 83.91],
  'chart-5': [0.4942, 0.0581, 61.03],
  sidebar: [1, 0, 0, 0.5],
  'sidebar-foreground': [0.2228, 0.0082, 128.88],
  'sidebar-primary': [0.4878, 0.0701, 125.78],
  'sidebar-primary-foreground': [1, 0, 0],
  'sidebar-accent': [1, 0, 0, 0.75],
  'sidebar-accent-foreground': [0.2228, 0.0082, 128.88],
  'sidebar-border': [0.2392, 0.0115, 122.28, 0.08],
  'sidebar-ring': [0.4878, 0.0701, 125.78],
  'wall-1': [0.9048, 0.0408, 119.36],
  'wall-2': [0.9322, 0.0226, 87.15],
  'wall-3': [0.8827, 0.0229, 134.96],
  glass: [1, 0, 0, 0.5],
  'glass-strong': [1, 0, 0, 0.74],
  'glass-thin': [1, 0, 0, 0.38],
  'glass-border': [1, 0, 0, 0.78],
  'glass-highlight': [1, 0, 0, 0.95]
}

const dark: ThemeColorsVariables = {
  background: [0.1479, 0.0027, 145.44],
  foreground: [0.9603, 0.008, 98.88],
  card: [1, 0, 0, 0.06],
  'card-foreground': [0.9603, 0.008, 98.88],
  popover: [0.2371, 0.0058, 121.89, 0.72],
  'popover-foreground': [0.9603, 0.008, 98.88],
  primary: [0.7919, 0.0759, 120.55],
  'primary-foreground': [0.2323, 0.0302, 125.41],
  secondary: [1, 0, 0, 0.07],
  'secondary-foreground': [0.9603, 0.008, 98.88],
  muted: [1, 0, 0, 0.07],
  'muted-foreground': [0.711, 0.0101, 100.05],
  accent: [1, 0, 0, 0.07],
  'accent-foreground': [0.9603, 0.008, 98.88],
  destructive: [0.704, 0.191, 22.216],
  'destructive-foreground': [0.985, 0.002, 247.839],
  success: [0.792, 0.209, 151.711],
  'success-foreground': [0.2228, 0.0082, 128.88],
  border: [1, 0, 0, 0.08],
  input: [1, 0, 0, 0.12],
  ring: [0.7919, 0.0759, 120.55],
  'chart-1': [0.4878, 0.0701, 125.78],
  'chart-2': [0.6583, 0.0883, 120.51],
  'chart-3': [0.7919, 0.0759, 120.55],
  'chart-4': [0.5292, 0.097, 83.91],
  'chart-5': [0.4942, 0.0581, 61.03],
  sidebar: [1, 0, 0, 0.06],
  'sidebar-foreground': [0.9603, 0.008, 98.88],
  'sidebar-primary': [0.7919, 0.0759, 120.55],
  'sidebar-primary-foreground': [0.2323, 0.0302, 125.41],
  'sidebar-accent': [1, 0, 0, 0.1],
  'sidebar-accent-foreground': [0.9603, 0.008, 98.88],
  'sidebar-border': [1, 0, 0, 0.08],
  'sidebar-ring': [0.7919, 0.0759, 120.55],
  'wall-1': [0.6154, 0.0917, 123.29, 0.42],
  'wall-2': [0.6168, 0.0769, 79.37, 0.2],
  'wall-3': [0.4677, 0.0463, 153.29, 0.3],
  glass: [1, 0, 0, 0.06],
  'glass-strong': [0.2371, 0.0058, 121.89, 0.72],
  'glass-thin': [1, 0, 0, 0.05],
  'glass-border': [1, 0, 0, 0.14],
  'glass-highlight': [1, 0, 0, 0.16]
}

export const theme: ThemeColors = {
  [ThemeMode.LIGHT]: light,
  [ThemeMode.DARK]: dark
}
