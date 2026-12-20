import type { Job } from '@libs/asset-contract'

import { View } from 'react-native'

import { JOB_TYPE_NAMES, jobReasonName, jobTitleName } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { Button, Icons, Progress, Text } from '@libs/ui-native'

function StatusIcon({ status }: { status: Job['status'] }) {
  if (status === 'failed') return <Icons.CircleX size={18} className="text-destructive" />
  if (status === 'succeeded') return <Icons.Check size={18} className="text-muted-foreground" />
  if (status === 'canceled') return <Icons.X size={18} className="text-muted-foreground" />
  return <Icons.Loader size={18} className="text-muted-foreground" />
}

interface JobRowProps {
  readonly job: Job
  /** 给了就在失败的任务上显示「重试」。 */
  readonly onRetry?: (id: string) => void
  readonly retrying?: boolean
  /** 这个任务刚才重试没成功。 */
  readonly retryFailed?: boolean
}

/** 一个处理任务：处理的是什么、哪一类任务、状态与进度；失败时给出人能看懂的原因。 */
export function JobRow({ job, onRetry, retrying = false, retryFailed = false }: JobRowProps) {
  const { t, i18n } = useTranslation('product')
  const finished = job.finishedAt
    ? new Date(job.finishedAt).toLocaleString(i18n.language, { dateStyle: 'short', timeStyle: 'short' })
    : null

  return (
    <View testID={`job-${job.status}`} className="border-border bg-card gap-2 rounded-2xl border px-4 py-3">
      <View className="flex-row items-center gap-3">
        <StatusIcon status={job.status} />
        <View className="flex-1 gap-0.5">
          <Text className="font-sans-medium text-sm" numberOfLines={1}>
            {job.assetTitle ?? t(`activity.${jobTitleName(job.type)}`)}
          </Text>
          <Text className="text-muted-foreground text-xs" numberOfLines={1}>
            {[t(`activity.type.${JOB_TYPE_NAMES[job.type]}`), t(`activity.status.${job.status}`), finished]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
        {job.status === 'running' && (
          <Text className="text-muted-foreground text-xs">
            {t('library.uploadProgress', { percent: job.progress })}
          </Text>
        )}
        {job.status === 'failed' && onRetry && (
          <Button testID="job-retry" size="sm" variant="outline" disabled={retrying} onPress={() => onRetry(job.id)}>
            <Text>{t('activity.retry')}</Text>
          </Button>
        )}
      </View>
      {job.status === 'running' && <Progress value={job.progress} className="h-1.5" />}
      {job.status === 'failed' && (
        <Text testID="job-reason" className="text-destructive text-xs">
          {t(retryFailed ? 'activity.retryFailed' : `activity.reason.${jobReasonName(job.error?.code)}`)}
        </Text>
      )}
    </View>
  )
}
