import { useQuery } from '@tanstack/react-query'

import { router } from 'expo-router'
import { RefreshControl, View } from 'react-native'

import { contentQueries } from '@libs/api-client'
import { useTranslation } from '@libs/i18n'
import { Button, Icons, Skeleton, Text } from '@libs/ui-native'

import { pathsConfig } from '~/config/paths'
import { api } from '~/lib/api'
import { ScrollView } from '~/modules/common/styled'
import { UserOrganizationInvitationsBanner } from '~/modules/organization/invitations/user/user-organization-invitations'

import { AssetRow } from './asset-row'
import { ProductEmpty } from './empty'
import { JobRow } from './job-row'
import { useProduct } from './product-provider'
import { UploadList } from './upload-list'
import { isInProgress, useJobs } from './use-jobs'

/** Home 上「最近添加」列出的资产个数。 */
export const HOME_RECENT_LIMIT = 6

/**
 * Home：正在进行的事（这台手机的上传、工作区里还没结束的处理任务）和最近添加的资产。
 * 工作区里什么都没有时是一个空状态。
 */
export function HomeScreen() {
  const { t } = useTranslation('product')
  const { organizationId, uploads } = useProduct()

  const recent = useQuery(contentQueries.assets(api, { organizationId, limit: HOME_RECENT_LIMIT }))
  const jobs = useJobs()
  const running = (jobs.data?.items ?? []).filter(isInProgress)
  const assets = recent.data?.items ?? []
  const busy = uploads.items.length > 0 || running.length > 0

  if (recent.isSuccess && assets.length === 0 && !busy) {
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

  return (
    <ScrollView
      testID="home-screen"
      className="bg-background flex-1"
      contentContainerClassName="gap-6 px-6 pt-2 pb-6"
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={recent.isRefetching}
          onRefresh={() => {
            void recent.refetch()
            void jobs.refetch()
          }}
        />
      }
    >
      <UserOrganizationInvitationsBanner />

      <View testID="home-in-progress" className="gap-3">
        <View className="flex-row items-center justify-between">
          <Text className="font-sans-medium text-lg">{t('home.inProgress')}</Text>
          <Button
            testID="home-activity"
            size="sm"
            variant="ghost"
            onPress={() => router.navigate(pathsConfig.dashboard.user.activity)}
          >
            <Text>{t('topbar.activity')}</Text>
          </Button>
        </View>
        <UploadList />
        {running.map(job => (
          <JobRow key={job.id} job={job} />
        ))}
        {!busy && (
          <Text testID="home-nothing-running" className="text-muted-foreground text-sm">
            {t(jobs.isError ? 'home.loadFailed' : 'home.nothingRunning')}
          </Text>
        )}
      </View>

      <View testID="home-recent" className="gap-1">
        <View className="flex-row items-center justify-between">
          <Text className="font-sans-medium text-lg">{t('home.recent')}</Text>
          <Button
            testID="home-view-all"
            size="sm"
            variant="ghost"
            onPress={() => router.navigate(pathsConfig.dashboard.user.library)}
          >
            <Text>{t('home.viewAll')}</Text>
          </Button>
        </View>
        {recent.isPending ? (
          <View className="gap-3 pt-2">
            {Array.from({ length: 3 }, (_, index) => (
              <Skeleton key={index} className="h-12 rounded-2xl" />
            ))}
          </View>
        ) : recent.isError ? (
          <Text testID="home-recent-error" className="text-muted-foreground pt-2 text-sm">
            {t('home.loadFailed')}
          </Text>
        ) : (
          // The rows bring their own side padding for the full-width Library list; undo it here.
          <View className="-mx-6">
            {assets.map(asset => (
              <AssetRow key={asset.id} asset={asset} />
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  )
}
