import type { AssetDetail, AssetType } from '@libs/asset-contract'
import type { Icon } from '@libs/ui-native'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { Image } from 'expo-image'
import { router } from 'expo-router'
import { Linking, View } from 'react-native'

import { contentQueries, contentRequests } from '@libs/api-client'
import { assetMeta, formatBytes } from '@libs/asset-contract'
import { logger } from '@libs/common'
import { useTranslation } from '@libs/i18n'
import { Button, Icons, Skeleton, Text } from '@libs/ui-native'

import { pathsConfig } from '~/config/paths'
import { api } from '~/lib/api'
import { BaseHeader } from '~/modules/common/layout/header'
import { ScrollView } from '~/modules/common/styled'

import { useProduct } from './product-provider'

const TYPE_ICON: Record<AssetType, Icon> = {
  image: Icons.Image,
  video: Icons.Video,
  audio: Icons.Music,
  doc: Icons.FileText
}

/** The rows under the preview, in order. Rows without a value are left out. */
export function assetDetailRows(
  asset: AssetDetail,
  names: { project: string | null; tags: readonly string[] },
  t: (key: string) => string,
  locale: string
): Array<{ key: string; label: string; value: string }> {
  // Resolution or duration, when the file has one; the size has its own row.
  const meta = assetMeta(asset)
  const format = [t(`library.type.${asset.type}`), asset.mime, meta === formatBytes(asset.sizeBytes) ? '' : meta]
  const rows = [
    { key: 'format', label: t('library.detail.format'), value: format.filter(Boolean).join(' · ') },
    { key: 'size', label: t('library.detail.size'), value: formatBytes(asset.sizeBytes) },
    {
      key: 'added',
      label: t('library.detail.added'),
      value: new Date(asset.createdAt).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
    },
    { key: 'source', label: t('library.detail.source'), value: t(`library.source.${asset.source}`) },
    { key: 'project', label: t('library.project.label'), value: names.project ?? t('library.project.none') },
    { key: 'tags', label: t('library.tags.label'), value: names.tags.join(', ') }
  ]
  return rows.filter(row => row.value !== '')
}

/** 资产详情：预览图、基本信息、来源，以及在系统里打开原文件。 */
export function AssetDetailScreen({ id }: { id: string }) {
  const { t, i18n } = useTranslation('product')
  const { organizationId } = useProduct()
  const [opening, setOpening] = useState(false)
  const [openFailed, setOpenFailed] = useState(false)

  const asset = useQuery(contentQueries.asset(api, { organizationId, id }))
  const projects = useQuery(contentQueries.projects(api, { organizationId }))
  const tags = useQuery(contentQueries.tags(api, { organizationId }))
  // 详情页是推在标签页上面的一页：返回就回到原来的 Library（搜索词和筛选都还在）。
  // 从链接直接打开时没有上一页，回 Library。
  const back = () => (router.canGoBack() ? router.back() : router.replace(pathsConfig.dashboard.user.library))

  const open = async (detail: AssetDetail) => {
    const original = detail.versions.find(version => version.kind === 'original') ?? detail.versions[0]
    if (!original) return
    setOpening(true)
    setOpenFailed(false)
    try {
      // The link is signed for a short time, so it is asked for at the moment of opening.
      const { url } = await contentRequests.getVersionDownload(api, {
        organizationId,
        id: detail.id,
        versionId: original.id,
        disposition: 'inline'
      })
      await Linking.openURL(url)
    } catch (error) {
      logger.error('Failed to open the original file', error)
      setOpenFailed(true)
    } finally {
      setOpening(false)
    }
  }

  if (asset.isPending) {
    return (
      <View className="bg-background flex-1">
        <BaseHeader onBack={back} title={t('library.detail.title')} />
        <View testID="asset-detail-loading" className="gap-4 px-6 pt-4">
          <Skeleton className="h-56 rounded-3xl" />
          <Skeleton className="h-6 w-2/3 rounded-xl" />
          <Skeleton className="h-24 rounded-2xl" />
        </View>
      </View>
    )
  }

  if (asset.isError) {
    return (
      <View className="bg-background flex-1">
        <BaseHeader onBack={back} title={t('library.detail.title')} />
        <View testID="asset-detail-error" className="flex-1 items-center justify-center gap-4 px-8">
          <Text className="text-muted-foreground text-center">{t('library.detail.error')}</Text>
          <Button variant="outline" onPress={() => void asset.refetch()}>
            <Text>{t('library.retry')}</Text>
          </Button>
        </View>
      </View>
    )
  }

  const detail = asset.data
  const TypeIcon = TYPE_ICON[detail.type]
  const rows = assetDetailRows(
    detail,
    {
      project: projects.data?.items.find(project => project.id === detail.projectId)?.name ?? null,
      tags: (tags.data?.items ?? []).filter(tag => detail.tagIds.includes(tag.id)).map(tag => tag.name)
    },
    t,
    i18n.language
  )

  return (
    <View className="bg-background flex-1">
      <BaseHeader onBack={back} title={t('library.detail.title')} />
      <ScrollView
        testID="asset-detail"
        contentContainerClassName="gap-5 px-6 pt-2 pb-8"
        showsVerticalScrollIndicator={false}
      >
        <View className="bg-muted h-56 items-center justify-center overflow-hidden rounded-3xl">
          {detail.thumbnailUrl ? (
            <Image
              source={{ uri: detail.thumbnailUrl }}
              style={{ width: '100%', height: '100%' }}
              contentFit="contain"
              accessibilityLabel={t('library.detail.preview', { title: detail.title })}
            />
          ) : (
            <TypeIcon size={40} className="text-muted-foreground" />
          )}
        </View>

        <View className="gap-1">
          <Text testID="asset-detail-title" className="font-sans-medium text-xl">
            {detail.title}
          </Text>
          {detail.status !== 'ready' && (
            <Text className={detail.status === 'failed' ? 'text-destructive text-sm' : 'text-muted-foreground text-sm'}>
              {t(`library.status.${detail.status}`)}
            </Text>
          )}
        </View>

        <View className="border-border rounded-2xl border">
          {rows.map((row, index) => (
            <View
              key={row.key}
              testID={`asset-detail-${row.key}`}
              className={index === 0 ? 'gap-0.5 px-4 py-3' : 'border-border gap-0.5 border-t px-4 py-3'}
            >
              <Text className="text-muted-foreground text-xs">{row.label}</Text>
              <Text className="text-sm">{row.value}</Text>
            </View>
          ))}
        </View>

        {detail.sourceUrl && (
          <Button
            testID="asset-detail-source-page"
            variant="outline"
            onPress={() => void Linking.openURL(detail.sourceUrl ?? '')}
          >
            <Icons.ArrowUpRight size={16} className="text-muted-foreground" />
            <Text numberOfLines={1}>
              {t('library.detail.sourcePage')} {detail.sourceTitle ?? new URL(detail.sourceUrl).hostname}
            </Text>
          </Button>
        )}

        {detail.type === 'doc' && detail.status === 'ready' && (
          <Button
            testID="asset-detail-open-doc"
            onPress={() => router.navigate(pathsConfig.dashboard.user.doc(detail.id))}
          >
            <Icons.FileText size={16} className="text-primary-foreground" />
            <Text>{t('library.detail.openDoc')}</Text>
          </Button>
        )}
        {detail.versions.length > 0 && (
          <Button testID="asset-detail-open" disabled={opening} onPress={() => void open(detail)}>
            <Icons.Download size={16} className="text-primary-foreground" />
            <Text>{t('library.detail.open')}</Text>
          </Button>
        )}
        {openFailed && (
          <Text testID="asset-detail-open-failed" className="text-destructive text-center text-sm">
            {t('library.detail.openFailed')}
          </Text>
        )}
      </ScrollView>
    </View>
  )
}
