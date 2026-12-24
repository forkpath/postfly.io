import { useTranslation } from '@libs/i18n'
import { Icons } from '@libs/ui-native'

import { ProductEmpty } from '~/modules/product/empty'

/** Radar is the first tab and the screen the app opens on. */
export default function Radar() {
  const { t } = useTranslation('product')

  return (
    <ProductEmpty
      testID="radar-empty"
      icon={Icons.Radar}
      title={t('empty.radar.title')}
      description={t('empty.radar.description')}
      comingSoon
    />
  )
}
