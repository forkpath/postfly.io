import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import { router } from 'expo-router'
import { FlatList, RefreshControl, View } from 'react-native'

import { contentKeys, contentMutations } from '@libs/api-client'
import { logger } from '@libs/common'
import { useTranslation } from '@libs/i18n'
import { Button, Icons, Skeleton, Text } from '@libs/ui-native'

import { pathsConfig } from '~/config/paths'
import { api } from '~/lib/api'
import { BaseHeader } from '~/modules/common/layout/header'

import { ProductEmpty } from './empty'
import { JobRow } from './job-row'
import { useProduct } from './product-provider'
import { UploadList } from './upload-list'
import { useJobs } from './use-jobs'

/** Activity：这台手机正在上传的文件，加上工作区最近的处理任务；失败的可以看到原因并重试。 */
export function ActivityScreen() {
  const { t } = useTranslation('product')
  const { organizationId } = useProduct()
  const client = useQueryClient()
  const jobs = useJobs()
  const [retryFailed, setRetryFailed] = useState<string | null>(null)

  const refresh = () => {
    void client.invalidateQueries({ queryKey: contentKeys.jobs(organizationId) })
    void client.invalidateQueries({ queryKey: contentKeys.assets(organizationId) })
  }
  const retry = useMutation(
    contentMutations.retryJob.options(
      api,
      { organizationId },
      {
        onMutate: () => setRetryFailed(null),
        onSuccess: refresh,
        // 多半是已经在别的端重试过了：重新取一次，让列表显示真实状态。
        onError: (_error, { id }) => {
          setRetryFailed(id)
          refresh()
        }
      }
    )
  )
  // 这一页是推在标签页上面的：返回回到来的地方；从推送直接打开时没有上一页，回 Home。
  const back = () => {
    // TEMPORARY (PR 94 diagnosis): remove before merge.
    logger.info('[diag] activity back pressed', { canGoBack: router.canGoBack() })
    return router.canGoBack() ? router.back() : router.replace(pathsConfig.dashboard.user.index)
  }
  // TEMPORARY (PR 94 diagnosis): remove before merge.
  useEffect(() => {
    logger.info('[diag] activity mounted')
    return () => logger.info('[diag] activity unmounted')
  }, [])
  const items = jobs.data?.items ?? []

  return (
    <View className="bg-background flex-1">
      <BaseHeader onBack={back} title={t('activity.title')} />
      <FlatList
        testID="activity-list"
        data={items}
        keyExtractor={job => job.id}
        renderItem={({ item }) => (
          <JobRow
            job={item}
            onRetry={id => retry.mutate({ id })}
            retrying={retry.isPending}
            retryFailed={retryFailed === item.id}
          />
        )}
        contentContainerClassName="grow gap-2 px-6 pt-2 pb-6"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={jobs.isRefetching} onRefresh={() => void jobs.refetch()} />}
        ListHeaderComponent={<UploadList />}
        ListEmptyComponent={
          jobs.isPending ? (
            <View className="gap-2">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-16 rounded-2xl" />
              ))}
            </View>
          ) : jobs.isError ? (
            <View testID="activity-error" className="flex-1 items-center justify-center gap-4 px-8">
              <Text className="text-muted-foreground text-center">{t('activity.loadFailed')}</Text>
              <Button variant="outline" onPress={() => void jobs.refetch()}>
                <Text>{t('library.retry')}</Text>
              </Button>
            </View>
          ) : (
            <ProductEmpty
              testID="activity-empty"
              icon={Icons.Workflow}
              title={t('activity.title')}
              description={t('activity.empty')}
            />
          )
        }
      />
    </View>
  )
}
