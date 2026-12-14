import { View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Icons } from '@libs/ui-native'

import { UserOrganizationInvitationsBanner } from '~/modules/organization/invitations/user/user-organization-invitations'
import { ProductEmpty } from '~/modules/product/empty'

export default function Home() {
  const { t } = useTranslation('product')

  return (
    <View className="bg-background flex-1">
      <View className="px-6 pt-2">
        <UserOrganizationInvitationsBanner />
      </View>
      <ProductEmpty
        testID="home-empty"
        icon={Icons.House}
        title={t('empty.home.title')}
        description={t('empty.home.description')}
      />
    </View>
  )
}
