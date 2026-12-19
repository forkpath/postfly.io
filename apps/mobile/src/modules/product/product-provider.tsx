import type { ReactNode } from 'react'
import type { UploadQueue } from '@libs/api-client'

import { createContext, useContext, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import { View } from 'react-native'

import { flagQueries, resolveWorkspace, useUploadQueue } from '@libs/api-client'
import { useTranslation } from '@libs/i18n'
import { Button, Text } from '@libs/ui-native'

import { api } from '~/lib/api'
import { authClient } from '~/lib/auth'
import { Spinner } from '~/modules/common/spinner'

import { useUploadKeepAlive } from './upload-keep-alive'
import { MOBILE_UPLOAD_OPTIONS } from './upload-options'

interface ProductValue {
  organizationId: string
  uploads: UploadQueue
}

const ProductContext = createContext<ProductValue | null>(null)

/** 「当前工作区」查询的键前缀。切换或新建工作区后让它失效，标签页就会改用新的工作区。 */
export const PRODUCT_WORKSPACE_KEY = ['product', 'workspace'] as const

const workspaceClient = {
  listOrganizations: async () =>
    ((await authClient.organization.list({})) as unknown as Array<{ id: string }> | null) ?? [],
  activeOrganizationId: async () => {
    const session = (await authClient.getSession()) as unknown as {
      session?: { activeOrganizationId?: string | null }
    } | null
    return session?.session?.activeOrganizationId ?? null
  },
  setActive: (organizationId: string) => authClient.organization.setActive({ organizationId }),
  create: async (input: { name: string; slug: string }) =>
    (await authClient.organization.create(input)) as unknown as { id: string }
}

function Ready({ organizationId, children }: { organizationId: string; children: ReactNode }) {
  const uploads = useUploadQueue(api, organizationId, MOBILE_UPLOAD_OPTIONS)
  useUploadKeepAlive(uploads.items)
  const value = useMemo(() => ({ organizationId, uploads }), [organizationId, uploads])
  return <ProductContext.Provider value={value}>{children}</ProductContext.Provider>
}

/**
 * 登录后所有页面的外层：确定当前工作区（没有就建个人工作区）、启动时拉取功能开关，
 * 并让上传队列跨页面存活，切到别的页上传也不会中断。
 */
export function ProductProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation('product')
  const session = authClient.useSession()
  const userId = session.data?.user.id
  const name = session.data?.user.name?.trim()

  useQuery(flagQueries.all(api))
  const workspace = useQuery({
    queryKey: [...PRODUCT_WORKSPACE_KEY, userId],
    queryFn: () =>
      resolveWorkspace(workspaceClient, {
        name: name ? t('workspace.defaultName', { name }) : t('workspace.fallbackName')
      }),
    enabled: !!userId,
    staleTime: Infinity,
    retry: 1
  })

  if (workspace.data) {
    return <Ready organizationId={workspace.data.organizationId}>{children}</Ready>
  }

  if (workspace.isError) {
    return (
      <View className="bg-background flex-1 items-center justify-center gap-4 px-8">
        <Text className="text-muted-foreground text-center">{t('workspace.error')}</Text>
        <Button testID="workspace-retry" variant="outline" onPress={() => void workspace.refetch()}>
          <Text>{t('workspace.retry')}</Text>
        </Button>
      </View>
    )
  }

  return <Spinner modal={false} />
}

export function useProduct(): ProductValue {
  const value = useContext(ProductContext)
  if (!value) throw new Error('useProduct must be used inside ProductProvider')
  return value
}
