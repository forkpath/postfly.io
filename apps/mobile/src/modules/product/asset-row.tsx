import type { Asset, AssetType } from '@libs/asset-contract'
import type { Icon } from '@libs/ui-native'

import { Image } from 'expo-image'
import { router } from 'expo-router'
import { Pressable, View } from 'react-native'

import { assetMeta } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Icons, Text } from '@libs/ui-native'

import { pathsConfig } from '~/config/paths'

const TYPE_ICON: Record<AssetType, Icon> = {
  image: Icons.Image,
  video: Icons.Video,
  audio: Icons.Music,
  doc: Icons.FileText
}

/** 列表里的一条资产（Library、Home 共用）：缩略图、标题、类型和状态；点开进详情，文档进正文。 */
export function AssetRow({ asset }: { asset: Asset }) {
  const { t } = useTranslation('product')
  const TypeIcon = TYPE_ICON[asset.type]
  const status =
    asset.status === 'processing'
      ? t('library.status.processing')
      : asset.status === 'failed'
        ? t('library.status.failed')
        : null

  return (
    <Pressable
      testID={`asset-${asset.status}`}
      accessibilityRole="button"
      accessibilityLabel={t('library.open', { title: asset.title })}
      // 文档直接打开正文；其他类型进详情。
      onPress={() =>
        router.navigate(
          asset.type === 'doc' && asset.status === 'ready'
            ? pathsConfig.dashboard.user.doc(asset.id)
            : pathsConfig.dashboard.user.asset(asset.id)
        )
      }
      className="flex-row items-center gap-3 px-6 py-3 active:opacity-70"
    >
      <View className="bg-muted size-12 items-center justify-center overflow-hidden rounded-2xl">
        {asset.thumbnailUrl ? (
          <Image
            source={{ uri: asset.thumbnailUrl }}
            style={{ width: 48, height: 48 }}
            contentFit="cover"
            accessibilityIgnoresInvertColors
          />
        ) : (
          <TypeIcon size={20} className="text-muted-foreground" />
        )}
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="font-sans-medium text-sm" numberOfLines={1}>
          {asset.title}
        </Text>
        <Text className={cn('text-muted-foreground text-xs', asset.status === 'failed' && 'text-destructive')}>
          {[t(`library.type.${asset.type}`), status ?? assetMeta(asset)].join(' · ')}
        </Text>
      </View>
    </Pressable>
  )
}
