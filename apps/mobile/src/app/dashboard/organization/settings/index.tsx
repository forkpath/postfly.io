import { router } from 'expo-router'
import { View } from 'react-native'

import { toMemberRole } from '@libs/auth-contract'
import { useTranslation } from '@libs/i18n'
import { Icons, Text } from '@libs/ui-native'

import { pathsConfig } from '~/config/paths'
import { authClient } from '~/lib/auth'
import { SettingsTile } from '~/modules/common/settings-tile'
import { ScrollView } from '~/modules/common/styled'
import { DeleteOrganization } from '~/modules/organization/settings/delete-organization'
import { LeaveOrganization } from '~/modules/organization/settings/leave-organization'
import { OrganizationInfo } from '~/modules/organization/settings/organization-info'

/** 工作区设置：图标、名称，以及离开或删除这个工作区。只放工作区自己的事（D-068）。 */
export default function WorkspaceSettings() {
  const { t } = useTranslation('common')
  const { data: activeMember } = authClient.useActiveMember()

  const hasUpdatePermission = authClient.organization.checkRolePermission({
    permissions: {
      organization: ['update']
    },
    role: toMemberRole(activeMember?.role)
  })

  return (
    <ScrollView
      testID="workspace-settings"
      className="bg-background flex-1"
      contentContainerClassName="gap-8 py-6"
      bounces={false}
    >
      <OrganizationInfo />

      <View className="gap-6">
        {hasUpdatePermission && (
          <SettingsTile
            icon={Icons.IdCard}
            onPress={() => router.navigate(pathsConfig.dashboard.organization.settings.name)}
          >
            <Text testID="workspace-name">{t('name')}</Text>
          </SettingsTile>
        )}
        <LeaveOrganization />
        <DeleteOrganization />
      </View>
    </ScrollView>
  )
}
