import React from 'react'

import { router } from 'expo-router'
import { View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Icons, Text } from '@libs/ui-native'

import { pathsConfig } from '~/config/paths'
import { SettingsTile } from '~/modules/common/settings-tile'
import { ScrollView } from '~/modules/common/styled'
import { AccountInfo } from '~/modules/user/settings/account/account-info'
import { DeleteAccount } from '~/modules/user/settings/account/delete-account'

const sections = [
  [
    () => {
      const { t } = useTranslation('common')

      return (
        <SettingsTile
          icon={Icons.IdCard}
          onPress={() => router.navigate(pathsConfig.dashboard.user.settings.account.name)}
        >
          <Text testID="profile-name">{t('name')}</Text>
        </SettingsTile>
      )
    },
    () => {
      const { t } = useTranslation('common')
      return (
        <SettingsTile
          icon={Icons.AtSign}
          onPress={() => router.navigate(pathsConfig.dashboard.user.settings.account.email)}
        >
          <Text testID="profile-email">{t('email')}</Text>
        </SettingsTile>
      )
    }
  ],
  [DeleteAccount]
]

export default function Account() {
  return (
    <View className="bg-background flex-1">
      <ScrollView
        testID="profile-screen"
        className="bg-background flex-1 py-2"
        contentContainerClassName="gap-8"
        bounces={false}
      >
        {/* 头像在这里换：点头像上的按钮选图或移除（D-068）。 */}
        <AccountInfo />
        <View className="gap-6">
          {sections.map((section, index) => (
            <View key={index}>
              {section.map((item, index) => (
                <React.Fragment key={index}>{item()}</React.Fragment>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}
