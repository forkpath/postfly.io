import type { ViewProps } from 'react-native'

import * as React from 'react'

import { BlurView } from 'expo-blur'
import { View } from 'react-native'
import { useUniwind } from 'uniwind'

import { cn } from '@libs/ui-core'

type GlassMaterial = 'regular' | 'strong' | 'thin'

const MATERIAL_CLASS: Record<GlassMaterial, string> = {
  regular: 'bg-glass',
  strong: 'bg-glass-strong',
  thin: 'bg-glass-thin'
}

const MATERIAL_INTENSITY: Record<GlassMaterial, number> = {
  regular: 60,
  strong: 80,
  thin: 40
}

interface GlassViewProps extends ViewProps {
  /** 玻璃材质：regular 面板 / strong 浮层 / thin 列表项与输入 */
  readonly material?: GlassMaterial
  /** 覆盖默认模糊强度（0-100） */
  readonly intensity?: number
}

/**
 * 液态玻璃容器（React Native）。
 *
 * RN 没有 backdrop-filter，这里用 expo-blur 的 BlurView 做磨砂，再叠一层 `--glass*`
 * 半透明底色与白色高光描边，与 Web 端 `glass` 工具类保持一致的观感。
 */
function GlassView({ className, material = 'regular', intensity, children, ...props }: GlassViewProps) {
  const { theme } = useUniwind()
  const tint = theme === 'dark' ? 'dark' : 'light'

  return (
    <View className={cn('border-glass-border overflow-hidden rounded-lg border', className)} {...props}>
      <BlurView
        intensity={intensity ?? MATERIAL_INTENSITY[material]}
        tint={tint}
        style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
      />
      <View className={cn('absolute inset-0', MATERIAL_CLASS[material])} pointerEvents="none" />
      {children}
    </View>
  )
}

export { GlassView }
export type { GlassMaterial, GlassViewProps }
