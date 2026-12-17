import type { Asset, AssetType } from '@libs/asset-contract'
import type { Icon } from '@libs/ui-native'

import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'

import { FlatList, Pressable, RefreshControl, View } from 'react-native'

import { contentKeys, contentRequests } from '@libs/api-client'
import { assetMeta } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Button, Icons, Skeleton, Text } from '@libs/ui-native'

import { api } from '~/lib/api'

import { ProductEmpty } from './empty'
import { useProduct } from './product-provider'
import { UploadList } from './upload-list'
import { usePhotoUpload } from './use-photo-upload'

const FILTERS = ['all', 'video', 'image', 'audio', 'doc'] as const
type Filter = (typeof FILTERS)[number]

const PAGE_SIZE = 40
/** 实时推送接入之前，列表里有处理中的资产时每 2 秒刷新一次。 */
const PROCESSING_REFETCH_MS = 2000

const TYPE_ICON: Record<AssetType, Icon> = {
  image: Icons.Image,
  video: Icons.Video,
  audio: Icons.Music,
  doc: Icons.FileText
}

function AssetRow({ asset }: { asset: Asset }) {
  const { t } = useTranslation('product')
  const TypeIcon = TYPE_ICON[asset.type]
  const status =
    asset.status === 'processing'
      ? t('library.status.processing')
      : asset.status === 'failed'
        ? t('library.status.failed')
        : null

  return (
    <View testID={`asset-${asset.status}`} className="flex-row items-center gap-3 px-6 py-3">
      <View className="bg-muted size-12 items-center justify-center rounded-2xl">
        <TypeIcon size={20} className="text-muted-foreground" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="font-sans-medium text-sm" numberOfLines={1}>
          {asset.title}
        </Text>
        <Text className={cn('text-muted-foreground text-xs', asset.status === 'failed' && 'text-destructive')}>
          {[t(`library.type.${asset.type}`), status ?? assetMeta(asset)].join(' · ')}
        </Text>
      </View>
    </View>
  )
}

export function LibraryScreen() {
  const { t } = useTranslation('product')
  const { organizationId } = useProduct()
  const { pick, picking } = usePhotoUpload()
  const [filter, setFilter] = useState<Filter>('all')
  const type = filter === 'all' ? undefined : filter

  const assets = useInfiniteQuery({
    queryKey: [...contentKeys.assets(organizationId), 'infinite', { type }],
    queryFn: ({ pageParam }) =>
      contentRequests.listAssets(api, {
        organizationId,
        types: type ? [type] : undefined,
        limit: PAGE_SIZE,
        cursor: pageParam
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: page => page.nextCursor ?? undefined,
    refetchInterval: query =>
      query.state.data?.pages.some(page => page.items.some(asset => asset.status === 'processing'))
        ? PROCESSING_REFETCH_MS
        : false
  })
  const items = assets.data?.pages.flatMap(page => page.items) ?? []

  return (
    <View className="bg-background flex-1">
      <FlatList
        testID="library-list"
        data={items}
        keyExtractor={asset => asset.id}
        renderItem={({ item }) => <AssetRow asset={item} />}
        contentContainerClassName="grow pb-6"
        showsVerticalScrollIndicator={false}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (assets.hasNextPage && !assets.isFetchingNextPage) void assets.fetchNextPage()
        }}
        refreshControl={
          <RefreshControl
            refreshing={assets.isRefetching && !assets.isFetchingNextPage}
            onRefresh={() => void assets.refetch()}
          />
        }
        ListHeaderComponent={
          <View className="gap-4 px-6 pt-2 pb-2">
            <View className="flex-row items-center justify-between">
              <Text className="font-sans-medium text-2xl">{t('library.title')}</Text>
              <Button testID="library-upload" size="sm" disabled={picking} onPress={() => void pick()}>
                <Icons.Upload size={16} className="text-primary-foreground" />
                <Text>{t('library.upload')}</Text>
              </Button>
            </View>
            <FlatList
              horizontal
              data={FILTERS}
              keyExtractor={value => value}
              showsHorizontalScrollIndicator={false}
              contentContainerClassName="gap-2"
              renderItem={({ item: value }) => (
                <Pressable
                  testID={`library-filter-${value}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: filter === value }}
                  onPress={() => setFilter(value)}
                  className={cn('bg-muted rounded-full px-3.5 py-1.5', filter === value && 'bg-primary')}
                >
                  <Text className={cn('text-muted-foreground text-sm', filter === value && 'text-primary-foreground')}>
                    {t(`library.filter.${value}`)}
                  </Text>
                </Pressable>
              )}
            />
            <UploadList />
          </View>
        }
        ListEmptyComponent={
          assets.isPending ? (
            <View className="gap-3 px-6 pt-2">
              {Array.from({ length: 6 }, (_, index) => (
                <Skeleton key={index} className="h-12 rounded-2xl" />
              ))}
            </View>
          ) : assets.isError ? (
            <View testID="library-error" className="flex-1 items-center justify-center gap-4 px-8">
              <Text className="text-muted-foreground text-center">{t('library.error')}</Text>
              <Button variant="outline" onPress={() => void assets.refetch()}>
                <Text>{t('library.retry')}</Text>
              </Button>
            </View>
          ) : (
            <ProductEmpty
              testID="library-empty"
              icon={Icons.LayoutGrid}
              title={t('library.empty.title')}
              description={filter === 'all' ? t('library.empty.description') : t('library.empty.filtered')}
            />
          )
        }
      />
    </View>
  )
}
