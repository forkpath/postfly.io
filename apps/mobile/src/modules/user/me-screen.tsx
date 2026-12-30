import type { ReactNode } from 'react'

import { useState } from 'react'

import Constants from 'expo-constants'
import * as Linking from 'expo-linking'
import { router } from 'expo-router'
import * as StoreReview from 'expo-store-review'
import { Alert, Pressable, Share, View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Avatar, AvatarFallback, AvatarImage, Icons, Text } from '@libs/ui-native'

import { appConfig } from '~/config/app'
import { pathsConfig } from '~/config/paths'
import { authClient } from '~/lib/auth'
import { checkForUpdate, restartToUpdate } from '~/modules/common/check-for-updates'
import { SettingsTile } from '~/modules/common/settings-tile'
import { ScrollView } from '~/modules/common/styled'
import { AccountSwitcher } from '~/modules/organization/account-switcher'
import { Logout } from '~/modules/user/settings/account/logout'
import { I18nSettings } from '~/modules/user/settings/i18n'
import { ThemeSettings } from '~/modules/user/settings/theme'

const share = () => Share.share({ title: Constants.expoConfig?.name, message: appConfig.url })

const rate = async () => {
  if (await StoreReview.hasAction()) return StoreReview.requestReview()
  return share()
}

const Group = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <View testID={`me-group-${id}`}>
    <Text role="heading" className="text-muted-foreground px-6 pb-1 text-xs tracking-widest uppercase">
      {title}
    </Text>
    {children}
  </View>
)

/** Who is signed in. Opens the profile: photo, name, email and deleting the account. */
const Profile = () => {
  const { data } = authClient.useSession()
  const user = data?.user

  return (
    <Pressable
      testID="me-profile"
      role="button"
      className="active:bg-accent mx-6 flex-row items-center gap-4 rounded-2xl border border-border p-4"
      onPress={() => router.navigate(pathsConfig.dashboard.user.settings.account.index)}
    >
      <Avatar className="size-14" alt={user?.name ?? ''}>
        <AvatarImage source={{ uri: user?.image ?? undefined }} />
        <AvatarFallback>
          <Icons.UserRound size={24} className="text-muted-foreground" />
        </AvatarFallback>
      </Avatar>
      <View className="flex-1">
        <Text className="font-sans-semibold text-lg" numberOfLines={1}>
          {user?.name}
        </Text>
        <Text className="text-muted-foreground text-sm" numberOfLines={1}>
          {user?.email}
        </Text>
      </View>
      <Icons.ChevronRight size={20} className="text-muted-foreground" />
    </Pressable>
  )
}

/** Checks for an in-app update and always says what it found (D-068). */
const CheckForUpdates = () => {
  const { t } = useTranslation(['common', 'product'])
  const [checking, setChecking] = useState(false)
  const version = Constants.expoConfig?.version ?? ''

  const check = async () => {
    setChecking(true)
    const result = await checkForUpdate()
    setChecking(false)

    if (result === 'ready') {
      Alert.alert(t('product:me.update.available'), t('product:me.update.availableBody'), [
        { text: t('product:me.update.later'), style: 'cancel' },
        { text: t('product:me.update.install'), onPress: () => void restartToUpdate() }
      ])
      return
    }
    if (result === 'current') {
      Alert.alert(t('product:me.update.upToDate'), t('product:me.update.upToDateBody', { version }))
      return
    }
    if (result === 'unavailable') {
      Alert.alert(t('product:me.update.unavailable'), t('product:me.update.unavailableBody'))
      return
    }
    Alert.alert(t('product:me.update.failed'), t('product:me.update.failedBody'))
  }

  return (
    <SettingsTile icon={Icons.RefreshCw} onPress={() => void check()} loading={checking} disabled={checking}>
      <Text testID="me-check-updates">{t('checkForUpdates')}</Text>
    </SettingsTile>
  )
}

/**
 * The Me tab (D-063, regrouped in D-068): the person, their work in progress, the workspace they
 * work in, its plan, their preferences and their sign-in security. A row sits in the group it is
 * about: running tasks are not a workspace setting and neither is the plan, so each stands on its
 * own. Signing out stands alone at the end.
 */
export function MeScreen() {
  const { t } = useTranslation(['common', 'auth', 'product'])
  const go = (href: string) => () => router.navigate(href)
  const { settings } = pathsConfig.dashboard.user

  return (
    <ScrollView
      testID="me-screen"
      className="bg-background flex-1"
      contentContainerClassName="gap-7 pt-2 pb-10"
      showsVerticalScrollIndicator={false}
    >
      <View className="gap-3">
        <Profile />
        <SettingsTile icon={Icons.ListChecks} onPress={go(pathsConfig.dashboard.user.activity)}>
          <Text testID="me-activity">{t('product:topbar.activity')}</Text>
        </SettingsTile>
      </View>

      <Group id="workspace" title={t('product:me.workspace')}>
        <View className="px-4 pb-1">
          <AccountSwitcher />
        </View>
        <SettingsTile icon={Icons.Building} onPress={go(pathsConfig.dashboard.organization.settings.index)}>
          <Text testID="me-workspace-settings">{t('product:me.workspaceSettings')}</Text>
        </SettingsTile>
        <SettingsTile icon={Icons.UsersRound} onPress={go(pathsConfig.dashboard.organization.members)}>
          <Text testID="me-members">{t('members')}</Text>
        </SettingsTile>
      </Group>

      <Group id="billing" title={t('product:me.planBilling')}>
        <SettingsTile icon={Icons.Wallet} onPress={go(settings.billing)}>
          <Text testID="me-billing">{t('billing')}</Text>
        </SettingsTile>
      </Group>

      <Group id="preferences" title={t('product:me.preferences')}>
        <ThemeSettings />
        <I18nSettings />
        <SettingsTile icon={Icons.Bell} onPress={go(settings.general.notifications)}>
          <Text testID="me-notifications">{t('notifications')}</Text>
        </SettingsTile>
      </Group>

      <Group id="security" title={t('security')}>
        <SettingsTile icon={Icons.Lock} onPress={go(settings.account.password)}>
          <Text testID="me-password">{t('auth:password')}</Text>
        </SettingsTile>
        <SettingsTile icon={Icons.ShieldCheck} onPress={go(settings.account.twoFactor)}>
          <Text testID="me-two-factor">{t('auth:account.twoFactor.title')}</Text>
        </SettingsTile>
        <SettingsTile icon={Icons.MonitorSmartphone} onPress={go(settings.account.sessions)}>
          <Text testID="me-sessions">{t('auth:account.sessions.title')}</Text>
        </SettingsTile>
        <SettingsTile icon={Icons.Workflow} onPress={go(settings.account.accounts)}>
          <Text testID="me-accounts">{t('auth:account.accounts.title')}</Text>
        </SettingsTile>
      </Group>

      <Group id="about" title={t('about')}>
        <CheckForUpdates />
        <SettingsTile icon={Icons.ThumbsUp} onPress={rate}>
          <Text>{t('rate')}</Text>
        </SettingsTile>
        <SettingsTile icon={Icons.Share2} onPress={share}>
          <Text>{t('share')}</Text>
        </SettingsTile>
        <SettingsTile icon={Icons.FileText} onPress={() => Linking.openURL(`${appConfig.url}/legal/privacy-policy`)}>
          <Text>{t('privacy')}</Text>
        </SettingsTile>
      </Group>

      <View testID="me-sign-out">
        <Logout />
      </View>

      <Text testID="me-version" className="text-muted-foreground text-center text-xs">
        {t('product:me.version', { version: Constants.expoConfig?.version ?? '' })}
      </Text>
    </ScrollView>
  )
}
