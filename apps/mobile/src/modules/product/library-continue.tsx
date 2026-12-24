import { router } from 'expo-router'
import { View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Button, Text } from '@libs/ui-native'

import { pathsConfig } from '~/config/paths'

import { JobRow } from './job-row'
import { useProduct } from './product-provider'
import { UploadList } from './upload-list'
import { isInProgress, useJobs } from './use-jobs'

/**
 * What is still being worked on, at the top of the Library: uploads from this phone and the
 * workspace's unfinished processing jobs, with a way into Activity. It takes no room while nothing
 * is running. (This is what the former Home tab showed; Home was merged into the Library, D-063.)
 */
export function LibraryContinue() {
  const { t } = useTranslation('product')
  const { uploads } = useProduct()
  const jobs = useJobs()
  const running = (jobs.data?.items ?? []).filter(isInProgress)

  if (uploads.items.length === 0 && running.length === 0) return null

  return (
    <View testID="library-continue" className="gap-3">
      <View className="flex-row items-center justify-between">
        <Text className="font-sans-medium text-lg">{t('home.inProgress')}</Text>
        <Button
          testID="library-activity"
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
    </View>
  )
}
