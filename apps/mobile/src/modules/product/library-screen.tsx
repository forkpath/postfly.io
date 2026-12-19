import type { Asset, AssetType } from '@libs/asset-contract'
import type { Icon } from '@libs/ui-native'

import { useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'

import { Image } from 'expo-image'
import { router } from 'expo-router'
import { Alert, FlatList, Pressable, RefreshControl, View } from 'react-native'

import { contentKeys, contentQueries, contentRequests } from '@libs/api-client'
import { assetMeta } from '@libs/asset-contract'
import { useDebounceCallback } from '@libs/common'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Button, Icons, Input, Skeleton, Text } from '@libs/ui-native'

import { pathsConfig } from '~/config/paths'
import { api } from '~/lib/api'

import { ProductEmpty } from './empty'
import { EMPTY_LIBRARY_FILTER, isFiltered, sheetFilterCount, toAssetFilter } from './library-filter'
import { LibraryFilterSheet } from './library-filter-sheet'
import { useProduct } from './product-provider'
import { UploadList } from './upload-list'
import { useDeviceUpload } from './use-device-upload'

const FILTERS = ['all', 'video', 'image', 'audio', 'doc'] as const
/** 停止输入这么久之后才搜索，免得每敲一个字发一次请求。 */
const SEARCH_DEBOUNCE_MS = 300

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
    <Pressable
      testID={`asset-${asset.status}`}
      accessibilityRole="button"
      accessibilityLabel={t('library.open', { title: asset.title })}
      onPress={() => router.navigate(pathsConfig.dashboard.user.asset(asset.id))}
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

export function LibraryScreen() {
  const { t } = useTranslation('product')
  const { organizationId } = useProduct()
  const { pick, picking } = useDeviceUpload()
  const [filter, setFilter] = useState(EMPTY_LIBRARY_FILTER)
  // The box shows every keystroke; the list follows once typing pauses.
  const [typed, setTyped] = useState('')
  const [sheetOpen, setSheetOpen] = useState(false)
  const search = useDebounceCallback((q: string) => setFilter(current => ({ ...current, q })), SEARCH_DEBOUNCE_MS)

  const projects = useQuery(contentQueries.projects(api, { organizationId }))
  const tags = useQuery(contentQueries.tags(api, { organizationId }))

  // A relative range moves with the clock, so the cache key holds the range the user chose, not the
  // moment it starts at; otherwise every render would be a new list.
  const chosen = { ...toAssetFilter({ ...filter, range: null }), range: filter.range }
  const sheetCount = sheetFilterCount(filter)

  const assets = useInfiniteQuery({
    queryKey: [...contentKeys.assets(organizationId), 'infinite', chosen],
    queryFn: ({ pageParam }) =>
      contentRequests.listAssets(api, {
        organizationId,
        ...toAssetFilter(filter),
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
        // 键盘开着时点筛选或条目，第一下就生效，而不是只收起键盘。
        keyboardShouldPersistTaps="handled"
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
              <Button
                testID="library-upload"
                size="sm"
                disabled={picking !== null}
                onPress={() =>
                  Alert.alert(t('library.upload'), undefined, [
                    { text: t('capture.pick'), onPress: () => void pick('photos') },
                    { text: t('capture.pickFiles'), onPress: () => void pick('files') },
                    { text: t('capture.cancel'), style: 'cancel' }
                  ])
                }
              >
                <Icons.Upload size={16} className="text-primary-foreground" />
                <Text>{t('library.upload')}</Text>
              </Button>
            </View>
            <View className="flex-row items-center gap-2">
              <Input
                testID="library-search"
                className="flex-1"
                value={typed}
                placeholder={t('library.search')}
                accessibilityLabel={t('library.search')}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                clearButtonMode="while-editing"
                onChangeText={text => {
                  setTyped(text)
                  search(text)
                }}
              />
              <Button
                testID="library-filters"
                variant={sheetCount > 0 ? 'default' : 'outline'}
                accessibilityLabel={t('library.filters.title')}
                onPress={() => setSheetOpen(true)}
              >
                <Icons.ListFilter
                  size={16}
                  className={sheetCount > 0 ? 'text-primary-foreground' : 'text-muted-foreground'}
                />
                <Text testID="library-filters-count">
                  {sheetCount > 0 ? t('library.filters.count', { count: sheetCount }) : t('library.filters.title')}
                </Text>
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
                  accessibilityState={{ selected: filter.type === value }}
                  onPress={() => setFilter(current => ({ ...current, type: value }))}
                  className={cn('bg-muted rounded-full px-3.5 py-1.5', filter.type === value && 'bg-primary')}
                >
                  <Text
                    className={cn('text-muted-foreground text-sm', filter.type === value && 'text-primary-foreground')}
                  >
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
              description={isFiltered(filter) ? t('library.empty.filtered') : t('library.empty.description')}
            />
          )
        }
      />
      <LibraryFilterSheet
        open={sheetOpen}
        state={filter}
        projects={projects.data?.items ?? []}
        tags={tags.data?.items ?? []}
        onChange={setFilter}
        onClose={() => setSheetOpen(false)}
      />
    </View>
  )
}
