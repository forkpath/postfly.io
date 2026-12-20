import type { DocEditorColors, DocEditorReport, DocTokenAnswer } from './doc-editor-contract'

import { useCallback, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { router } from 'expo-router'
import { View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { docQueries, docRequests } from '@libs/api-client'
import { collabDocumentName } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { Icons, Skeleton, Text } from '@libs/ui-native'

import { pathsConfig } from '~/config/paths'
import { api } from '~/lib/api'
import { getBaseUrl } from '~/lib/api/base-url'
import { authClient } from '~/lib/auth'
import { BaseHeader } from '~/modules/common/layout/header'
import { ProductEmpty } from '~/modules/product/empty'
import { useProduct } from '~/modules/product/product-provider'

import { docStatus } from './doc-editor-contract'
import DocEditorDom from './doc-editor-dom'

type DocProblem = 'forbidden' | 'not_found' | 'rejected' | 'trashed'

/** The HTTP status of a failed request, when there was an answer at all. */
export function statusOf(error: unknown): number | null {
  const direct = (error as { status?: unknown } | null)?.status
  const nested = (error as { response?: { status?: unknown } } | null)?.response?.status
  return typeof direct === 'number' ? direct : typeof nested === 'number' ? nested : null
}

/** The collaboration endpoint that sits next to the API, for example wss://app.example.com/collab. */
export function collabEndpoint(origin: string): string {
  return `${origin.replace(/^http/, 'ws')}/collab`
}

const FALLBACK_COLORS: DocEditorColors = {
  background: '#f1f0ea',
  foreground: '#1b1d19',
  muted: 'rgba(30, 33, 26, 0.06)',
  mutedForeground: '#62655c',
  border: 'rgba(30, 33, 26, 0.08)',
  primary: '#55653a'
}

function useEditorColors(): DocEditorColors {
  const [background, foreground, muted, mutedForeground, border, primary] = useCSSVariable([
    '--background',
    '--foreground',
    '--muted',
    '--muted-foreground',
    '--border',
    '--primary'
  ])
  return useMemo(() => {
    const color = (value: unknown, fallback: string) => (typeof value === 'string' && value ? value : fallback)
    return {
      background: color(background, FALLBACK_COLORS.background),
      foreground: color(foreground, FALLBACK_COLORS.foreground),
      muted: color(muted, FALLBACK_COLORS.muted),
      mutedForeground: color(mutedForeground, FALLBACK_COLORS.mutedForeground),
      border: color(border, FALLBACK_COLORS.border),
      primary: color(primary, FALLBACK_COLORS.primary)
    }
  }, [background, foreground, muted, mutedForeground, border, primary])
}

/**
 * 文档页：标题和连接状态是原生的，正文在一个 WebView 里，用的是和 Web 端同一套文档结构与协作连接。
 * 令牌由原生这边去取（登录状态在 App 里，不在 WebView 里）。
 */
export function DocScreen({ id }: { id: string }) {
  const { t } = useTranslation('product')
  const { organizationId } = useProduct()
  const session = authClient.useSession()
  const userId = session.data?.user.id
  const colors = useEditorColors()
  const [report, setReport] = useState<DocEditorReport | null>(null)
  const scope = useMemo(() => ({ organizationId, id }), [organizationId, id])

  const meta = useQuery({
    ...docQueries.doc(api, scope),
    retry: (count, error) => ![403, 404].includes(statusOf(error) ?? 0) && count < 2
  })
  // 文档页是推在标签页上面的一页：返回回到来的地方；从链接直接打开时没有上一页，回资产库。
  const back = () => (router.canGoBack() ? router.back() : router.replace(pathsConfig.dashboard.user.library))

  const fetchToken = useCallback(async (): Promise<DocTokenAnswer> => {
    try {
      return { ok: true, token: await docRequests.collabToken(api, scope) }
    } catch (error) {
      return { ok: false, status: statusOf(error) }
    }
  }, [scope])
  const onReport = useCallback((next: DocEditorReport) => {
    setReport(next)
    return Promise.resolve()
  }, [])
  const labels = useMemo(
    () => ({
      placeholder: t('doc.editor.placeholder'),
      bold: t('doc.editor.bold'),
      italic: t('doc.editor.italic'),
      heading: t('doc.editor.heading'),
      bulletList: t('doc.editor.bulletList'),
      taskList: t('doc.editor.taskList'),
      quote: t('doc.editor.quote'),
      undo: t('doc.editor.undo')
    }),
    [t]
  )

  const metaStatus = meta.isError ? statusOf(meta.error) : null
  const problem: DocProblem | null =
    report?.denied ??
    (metaStatus === 403 ? 'forbidden' : metaStatus === 404 ? 'not_found' : null) ??
    (meta.data?.deletedAt ? 'trashed' : null)
  const title = meta.data?.title ?? t('doc.fallbackTitle')
  const status = docStatus(report)
  // 正文到了（或离线时读到了手机上的副本）才算打开；在那之前显示占位。
  const opened = Boolean(report?.synced) || Boolean(report?.localReady && report.connection === 'offline')

  if (problem) {
    return (
      <View className="bg-background flex-1">
        <BaseHeader onBack={back} title={title} />
        <ProductEmpty
          testID={`doc-problem-${problem}`}
          icon={Icons.FileText}
          title={t(`doc.denied.${problem}.title`)}
          description={problem === 'rejected' ? t('doc.rejectedOnPhone') : t(`doc.denied.${problem}.description`)}
        />
      </View>
    )
  }

  return (
    <View testID="doc-screen" className="bg-background flex-1">
      <BaseHeader onBack={back} title={title} />
      <View className="flex-row items-center justify-center gap-2 px-6 pb-2">
        <Text testID={`doc-status-${status}`} className="text-muted-foreground text-xs">
          {t(`doc.status.${status}`)}
        </Text>
        {report && opened && !report.canEdit && (
          <Text testID="doc-view-only" className="text-muted-foreground text-xs">
            · {t('doc.status.viewOnly')}
          </Text>
        )}
      </View>
      <View className="flex-1">
        {userId && (
          <DocEditorDom
            endpoint={collabEndpoint(getBaseUrl())}
            documentName={collabDocumentName(organizationId, id)}
            userId={userId}
            labels={labels}
            colors={colors}
            fetchToken={fetchToken}
            onReport={onReport}
            dom={{ style: { flex: 1, backgroundColor: 'transparent' } }}
          />
        )}
        {!opened && (
          <View testID="doc-loading" pointerEvents="none" className="bg-background absolute inset-0 gap-3 px-6 pt-4">
            <Skeleton className="h-6 w-2/3 rounded-xl" />
            <Skeleton className="h-4 rounded-xl" />
            <Skeleton className="h-4 w-5/6 rounded-xl" />
          </View>
        )}
      </View>
    </View>
  )
}
