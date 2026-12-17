import type { UploadItem } from '@libs/api-client'

import { View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import { Button, Icons, Progress, Text } from '@libs/ui-native'

import { useProduct } from './product-provider'

function message(item: UploadItem, t: (key: string, options?: Record<string, unknown>) => string): string {
  if (item.state === 'rejected') {
    return t(item.rejection === 'tooLarge' ? 'library.uploadTooLarge' : 'library.uploadUnsupported', {
      name: item.name
    })
  }
  if (item.state === 'failed') return t('library.uploadFailed', { name: item.name })
  if (item.state === 'done') return t('capture.uploaded')
  if (item.state === 'queued') return t('library.uploadQueued', { name: item.name })
  if (item.state === 'waiting') return t('library.uploadWaiting', { name: item.name })
  return t('library.uploading', { name: item.name })
}

/** 当前会话里的上传：进度、失败后继续上传、移除。没有上传时不占位。 */
export function UploadList() {
  const { t } = useTranslation('product')
  const { uploads } = useProduct()

  if (uploads.items.length === 0) return null

  return (
    <View testID="upload-list" className="w-full gap-2">
      {uploads.items.map(item => (
        <View
          key={item.key}
          testID={`upload-${item.state}`}
          className="border-border bg-card gap-2 rounded-2xl border px-4 py-3"
        >
          <View className="flex-row items-center gap-3">
            <Text className="flex-1 text-sm" numberOfLines={1}>
              {message(item, t)}
            </Text>
            {(item.state === 'uploading' || item.state === 'waiting') && (
              <Text className="text-muted-foreground text-xs">
                {t('library.uploadProgress', { percent: item.percent })}
              </Text>
            )}
            {item.state === 'failed' && (
              <Button size="sm" variant="outline" onPress={() => uploads.retry(item.key)}>
                <Text>{t('library.uploadRetry')}</Text>
              </Button>
            )}
            {item.state !== 'uploading' && (
              <Button
                size="icon"
                variant="ghost"
                accessibilityLabel={t('library.uploadDismiss')}
                onPress={() => uploads.dismiss(item.key)}
              >
                <Icons.X size={16} className="text-muted-foreground" />
              </Button>
            )}
          </View>
          {item.state === 'uploading' && <Progress value={item.percent} className="h-1.5" />}
        </View>
      ))}
    </View>
  )
}
