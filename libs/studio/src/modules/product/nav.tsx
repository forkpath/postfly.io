import type { ReactNode } from 'react'

import { Icons } from '@libs/ui-web'

import { pathsConfig } from '../../config/paths'

export type ProductSection = 'home' | 'library' | 'studio' | 'radar' | 'publish'

export interface ProductNavItem {
  section: ProductSection
  href: string
  icon: ReactNode
}

/** Web / Desktop 侧栏与小屏底栏共用的一级导航；顺序即产品 IA。 */
export const PRODUCT_NAV: readonly ProductNavItem[] = [
  { section: 'home', href: pathsConfig.app.home, icon: <Icons.Home /> },
  { section: 'library', href: pathsConfig.app.library, icon: <Icons.LayoutGrid /> },
  { section: 'studio', href: pathsConfig.app.studio, icon: <Icons.PenLine /> },
  { section: 'radar', href: pathsConfig.app.radar, icon: <Icons.Radar /> },
  { section: 'publish', href: pathsConfig.app.publish, icon: <Icons.SendHorizontal /> }
]

export function activeProductSection(pathname: string): ProductSection | null {
  const match = PRODUCT_NAV.find(item => pathname === item.href || pathname.startsWith(`${item.href}/`))
  return match?.section ?? null
}
