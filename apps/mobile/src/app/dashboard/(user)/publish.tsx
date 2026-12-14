import { useTranslation } from '@libs/i18n'
import { Icons } from '@libs/ui-native'

import { ProductEmpty } from '~/modules/product/empty'

export default function Publish() {
  const { t } = useTranslation('product')

  return (
    <ProductEmpty
      testID="publish-empty"
      icon={Icons.SendHorizontal}
      title={t('empty.publish.title')}
      description={t('empty.publish.description')}
      comingSoon
    />
  )
}
