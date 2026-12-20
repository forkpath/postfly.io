import { Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'

import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'

/* 明暗主题切换 */
export function ModeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const { t } = useSiteTranslation()
  return (
    <button
      type="button"
      onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
      aria-label={t('nav.toggleTheme')}
      className="text-muted-foreground hover:text-foreground hover:bg-foreground/5 relative flex size-9 cursor-pointer items-center justify-center rounded-full transition-colors"
    >
      <Sun className="size-4 scale-100 rotate-0 transition-transform dark:scale-0 dark:-rotate-90" aria-hidden />
      <Moon
        className="absolute size-4 scale-0 rotate-90 transition-transform dark:scale-100 dark:rotate-0"
        aria-hidden
      />
    </button>
  )
}
