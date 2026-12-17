import type { AssetListFilter } from '@libs/api-client'
import type { AssetBatchAction } from '@libs/asset-contract'

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { contentKeys, contentMutations, contentQueries, contentRequests, useApiClient } from '@libs/api-client'

import { useWorkspaceId } from '../product-shell'

export const LIBRARY_PAGE_SIZE = 100
/** 实时推送接入 Library 之前，列表里有处理中的资产时每 2 秒刷新一次。 */
const PROCESSING_REFETCH_MS = 2000

/** 资产列表：按筛选条件分页，滚动到底部时取下一页。 */
export function useAssetList(filter: AssetListFilter) {
  const api = useApiClient()
  const organizationId = useWorkspaceId()
  return useInfiniteQuery({
    queryKey: [...contentKeys.assets(organizationId), 'infinite', filter],
    queryFn: ({ pageParam }) =>
      contentRequests.listAssets(api, { organizationId, ...filter, limit: LIBRARY_PAGE_SIZE, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: page => page.nextCursor ?? undefined,
    refetchInterval: query =>
      query.state.data?.pages.some(page => page.items.some(asset => asset.status === 'processing'))
        ? PROCESSING_REFETCH_MS
        : false
  })
}

/** 项目、标签、保存的视图：Library 各处共用同一份缓存。 */
export function useLibraryReferences() {
  const api = useApiClient()
  const organizationId = useWorkspaceId()
  const projects = useQuery(contentQueries.projects(api, { organizationId }))
  const tags = useQuery(contentQueries.tags(api, { organizationId }))
  const views = useQuery(contentQueries.savedViews(api, { organizationId }))
  return {
    projects: projects.data?.items ?? [],
    tags: tags.data?.items ?? [],
    views: views.data?.items ?? [],
    ready: projects.isSuccess && tags.isSuccess
  }
}

/** 资产相关的写操作；成功后让资产列表和详情重新取数。 */
export function useAssetActions() {
  const api = useApiClient()
  const client = useQueryClient()
  const organizationId = useWorkspaceId()
  const scope = { organizationId }
  const refresh = () => client.invalidateQueries({ queryKey: contentKeys.assets(organizationId) })

  const batch = useMutation(contentMutations.batchAssets.options(api, scope, { onSuccess: refresh }))
  const update = useMutation(contentMutations.updateAsset.options(api, scope, { onSuccess: refresh }))
  return {
    /** 对选中的资产执行一个操作，返回实际生效的 id。 */
    run: async (ids: string[], action: AssetBatchAction) => (await batch.mutateAsync({ ids, action })).ids,
    update: update.mutateAsync,
    pending: batch.isPending || update.isPending
  }
}

/** 项目、标签、视图的增删改；成功后刷新对应列表（删除项目或标签还会影响资产）。 */
export function useReferenceActions() {
  const api = useApiClient()
  const client = useQueryClient()
  const organizationId = useWorkspaceId()
  const scope = { organizationId }
  const refreshAll = () => client.invalidateQueries({ queryKey: contentKeys.organization(organizationId) })
  const refreshViews = () => client.invalidateQueries({ queryKey: contentKeys.savedViews(organizationId) })
  const options = { onSuccess: refreshAll }

  return {
    createProject: useMutation(contentMutations.createProject.options(api, scope, options)),
    updateProject: useMutation(contentMutations.updateProject.options(api, scope, options)),
    deleteProject: useMutation(contentMutations.deleteProject.options(api, scope, options)),
    createTag: useMutation(contentMutations.createTag.options(api, scope, options)),
    updateTag: useMutation(contentMutations.updateTag.options(api, scope, options)),
    deleteTag: useMutation(contentMutations.deleteTag.options(api, scope, options)),
    createView: useMutation(contentMutations.createSavedView.options(api, scope, { onSuccess: refreshViews })),
    deleteView: useMutation(contentMutations.deleteSavedView.options(api, scope, { onSuccess: refreshViews }))
  }
}

/** 资产详情，含全部版本。 */
export function useAssetDetail(id: string | null) {
  const api = useApiClient()
  const organizationId = useWorkspaceId()
  return useQuery({ ...contentQueries.asset(api, { organizationId, id: id ?? '' }), enabled: id !== null })
}

/** 取某个版本的限时直链；`inline` 用于预览，`attachment` 用于下载。 */
export function useVersionUrl(assetId: string | null, versionId: string | null) {
  const api = useApiClient()
  const organizationId = useWorkspaceId()
  return useQuery({
    queryKey: [...contentKeys.asset(organizationId, assetId ?? ''), 'inline', versionId],
    queryFn: () =>
      contentRequests.getVersionDownload(api, {
        organizationId,
        id: assetId as string,
        versionId: versionId as string,
        disposition: 'inline'
      }),
    enabled: assetId !== null && versionId !== null,
    // 链接 15 分钟有效；10 分钟后再用到时重新签发。
    staleTime: 10 * 60 * 1000,
    gcTime: 10 * 60 * 1000
  })
}

export function useDownloadVersion() {
  const api = useApiClient()
  const organizationId = useWorkspaceId()
  return async (assetId: string, versionId: string) => {
    const { url } = await contentRequests.getVersionDownload(api, {
      organizationId,
      id: assetId,
      versionId,
      disposition: 'attachment'
    })
    // 交给浏览器下载：响应头带 Content-Disposition: attachment，不会离开当前页面。
    window.location.assign(url)
  }
}
