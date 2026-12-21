import { useSiteTranslation } from '~/components/marketing/ui/use-site-translation'
import { LOCALES } from '~/constants/marketing/site'

/* 中英文切换：显示「另一种语言」的短标签 */
export function LanguageToggle() {
  const { i18n, t } = useSiteTranslation()
  const current = i18n.language?.startsWith('zh') ? 'zh' : 'en'
  const next = LOCALES.find(locale => locale.value !== current) ?? LOCALES[0]
  return (
    <button
      type="button"
      onClick={() => void i18n.changeLanguage(next.value)}
      aria-label={`${t('nav.switchLanguage')}: ${next.label}`}
      className="text-muted-foreground hover:text-foreground hover:bg-foreground/5 flex h-9 min-w-9 cursor-pointer items-center justify-center rounded-full px-2 text-xs font-semibold transition-colors"
    >
      {next.short}
    </button>
  )
}
