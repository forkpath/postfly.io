import type { TOptions } from 'i18next'

import { useTranslation } from 'react-i18next'

/*
 * 营销站文案都在 marketing 命名空间的 site 键下。
 * 很多键由数据拼出来（如 `faq.items.${id}.q`），所以这里接受任意字符串键。
 */
export function useSiteTranslation() {
  const { t, i18n } = useTranslation('marketing', { keyPrefix: 'site' })
  return { t: t as unknown as (key: string, options?: TOptions) => string, i18n }
}
