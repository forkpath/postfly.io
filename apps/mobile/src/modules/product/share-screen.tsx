import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { router } from 'expo-router'
import { View } from 'react-native'

import { contentQueries } from '@libs/api-client'
import { useTranslation } from '@libs/i18n'
import { Button, Icons, Text } from '@libs/ui-native'

import { pathsConfig } from '~/config/paths'
import { api } from '~/lib/api'
import { BaseHeader } from '~/modules/common/layout/header'
import { ScrollView } from '~/modules/common/styled'

import { useProduct } from './product-provider'
import { enablePush } from './push'
import { intakeCount } from './shared-items'
import { useShareIntake } from './use-share-intake'

/**
 * 别的 App 分享内容给 Postfly 后看到的一页（C-3.1 至 C-3.3）：列出收到了什么，可选一个项目，
 * 点保存后文件开始上传、链接交给后台解析，然后回到 Library。
 */
export function ShareScreen() {
  const { t } = useTranslation('product')
  const { organizationId } = useProduct()
  const { intake, saving, failed, save, dismiss } = useShareIntake()
  const projects = useQuery(contentQueries.projects(api, { organizationId }))
  const [projectId, setProjectId] = useState<string | null>(null)
  const count = intakeCount(intake)

  const leave = () => router.replace(pathsConfig.dashboard.user.library)
  const cancel = () => {
    dismiss()
    leave()
  }
  const confirm = async () => {
    const links = intake.links.length > 0
    if (!(await save(projectId))) return
    // 链接在后台处理，做完会发推送：这是第一次需要通知权限的时候，在这里问。已经答过就不会再弹。
    if (links) void enablePush({ ask: true })
    leave()
  }

  if (count === 0) {
    return (
      <View className="bg-background flex-1">
        <BaseHeader onBack={cancel} title={t('share.title')} />
        <View testID="share-empty" className="flex-1 items-center justify-center gap-4 px-8">
          <Text className="text-muted-foreground text-center">{t('share.empty')}</Text>
          <Button variant="outline" onPress={cancel}>
            <Text>{t('share.toLibrary')}</Text>
          </Button>
        </View>
      </View>
    )
  }

  return (
    <View className="bg-background flex-1">
      <BaseHeader onBack={cancel} title={t('share.title')} />
      <ScrollView contentContainerClassName="gap-6 px-6 py-4" showsVerticalScrollIndicator={false}>
        <View testID="share-items" className="gap-2">
          {intake.links.map(link => (
            <View
              key={link.url}
              className="border-border bg-card flex-row items-center gap-3 rounded-2xl border px-4 py-3"
            >
              <Icons.Globe2 size={18} className="text-muted-foreground" />
              <View className="flex-1">
                {link.title && (
                  <Text className="text-sm" numberOfLines={1}>
                    {link.title}
                  </Text>
                )}
                <Text className="text-muted-foreground text-xs" numberOfLines={1}>
                  {link.url}
                </Text>
              </View>
            </View>
          ))}
          {intake.files.map(file => (
            <View
              key={file.uri}
              className="border-border bg-card flex-row items-center gap-3 rounded-2xl border px-4 py-3"
            >
              <Icons.FileText size={18} className="text-muted-foreground" />
              <Text className="flex-1 text-sm" numberOfLines={1}>
                {file.name}
              </Text>
            </View>
          ))}
          {intake.notes.map((note, index) => (
            <View key={`note-${index}`} className="border-border bg-card flex-row gap-3 rounded-2xl border px-4 py-3">
              <Icons.Pencil size={18} className="text-muted-foreground" />
              <Text className="flex-1 text-sm" numberOfLines={3}>
                {note}
              </Text>
            </View>
          ))}
          {intake.links.length > 0 && <Text className="text-muted-foreground text-xs">{t('share.linkHint')}</Text>}
        </View>

        {(projects.data?.items.length ?? 0) > 0 && (
          <View className="gap-2">
            <Text className="text-muted-foreground text-xs">{t('share.project')}</Text>
            <View className="flex-row flex-wrap gap-2">
              <Button
                testID="share-project-none"
                size="sm"
                variant={projectId === null ? 'default' : 'outline'}
                onPress={() => setProjectId(null)}
              >
                <Text>{t('share.noProject')}</Text>
              </Button>
              {projects.data?.items.map(project => (
                <Button
                  key={project.id}
                  testID={`share-project-${project.id}`}
                  size="sm"
                  variant={projectId === project.id ? 'default' : 'outline'}
                  onPress={() => setProjectId(project.id)}
                >
                  <Text>{project.name}</Text>
                </Button>
              ))}
            </View>
          </View>
        )}

        {failed && (
          <Text testID="share-failed" className="text-destructive text-center text-sm">
            {t('share.failed')}
          </Text>
        )}

        <View className="gap-3">
          <Button testID="share-save" disabled={saving} onPress={() => void confirm()}>
            <Text>{saving ? t('share.saving') : t('share.save', { count })}</Text>
          </Button>
          <Button testID="share-cancel" variant="ghost" disabled={saving} onPress={cancel}>
            <Text>{t('share.cancel')}</Text>
          </Button>
        </View>
      </ScrollView>
    </View>
  )
}
