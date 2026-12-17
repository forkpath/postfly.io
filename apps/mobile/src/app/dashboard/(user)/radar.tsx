import { useTranslation } from '@libs/i18n'
import { Icons } from '@libs/ui-native'

import { ProductEmpty } from '~/modules/product/empty'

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
