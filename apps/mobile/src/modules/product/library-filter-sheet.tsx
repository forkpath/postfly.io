import type { ReactNode } from 'react'
import type { LibraryFilterState } from './library-filter'
import type { Project, Tag } from '@libs/asset-contract'

import { Modal, Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { NO_PROJECT } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Button, Text } from '@libs/ui-native'

import { ScrollView } from '~/modules/common/styled'

import { clearSheetFilters, LIBRARY_RANGES, sheetFilterCount, toggleTag } from './library-filter'

interface OptionProps {
  readonly testID: string
  readonly selected: boolean
  readonly onPress: () => void
  readonly children: string
}

function Option({ testID, selected, onPress, children }: OptionProps) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={cn('bg-muted rounded-full px-3.5 py-2', selected && 'bg-primary')}
    >
      <Text className={cn('text-muted-foreground text-sm', selected && 'text-primary-foreground')}>{children}</Text>
    </Pressable>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-3">
      <Text className="font-sans-medium text-sm">{title}</Text>
      <View className="flex-row flex-wrap gap-2">{children}</View>
    </View>
  )
}

export interface LibraryFilterSheetProps {
  readonly open: boolean
  readonly state: LibraryFilterState
  readonly projects: readonly Project[]
  readonly tags: readonly Tag[]
  readonly onChange: (state: LibraryFilterState) => void
  readonly onClose: () => void
}

/**
 * Library 的筛选面板：加入时间、项目、标签。每次点选立即生效，列表在面板后面同步刷新；
 * 类型在列表上方的标签里选，搜索在搜索框里输，这里不重复。
 */
export function LibraryFilterSheet({ open, state, projects, tags, onChange, onClose }: LibraryFilterSheetProps) {
  const { t } = useTranslation('product')
  const insets = useSafeAreaInsets()

  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View testID="library-filter-sheet" className="bg-background flex-1" style={{ paddingBottom: insets.bottom }}>
        <View className="flex-row items-center justify-between px-6 pt-6 pb-2">
          <Text className="font-sans-medium text-xl">{t('library.filters.title')}</Text>
          <Button testID="library-filter-done" size="sm" onPress={onClose}>
            <Text>{t('library.manage.done')}</Text>
          </Button>
        </View>

        <ScrollView contentContainerClassName="gap-6 px-6 py-4" showsVerticalScrollIndicator={false}>
          <Section title={t('library.range.label')}>
            <Option
              testID="library-range-any"
              selected={state.range === null}
              onPress={() => onChange({ ...state, range: null })}
            >
              {t('library.range.any')}
            </Option>
            {LIBRARY_RANGES.map(range => (
              <Option
                key={range}
                testID={`library-range-${range}`}
                selected={state.range === range}
                onPress={() => onChange({ ...state, range })}
              >
                {t(`library.range.${range}`)}
              </Option>
            ))}
          </Section>

          <Section title={t('library.project.label')}>
            <Option
              testID="library-project-any"
              selected={state.projectId === null}
              onPress={() => onChange({ ...state, projectId: null })}
            >
              {t('library.project.any')}
            </Option>
            <Option
              testID="library-project-none"
              selected={state.projectId === NO_PROJECT}
              onPress={() => onChange({ ...state, projectId: NO_PROJECT })}
            >
              {t('library.project.none')}
            </Option>
            {projects.map(project => (
              <Option
                key={project.id}
                testID={`library-project-${project.name}`}
                selected={state.projectId === project.id}
                onPress={() => onChange({ ...state, projectId: project.id })}
              >
                {project.name}
              </Option>
            ))}
          </Section>

          <Section title={t('library.tags.label')}>
            {tags.length === 0 ? (
              <Text className="text-muted-foreground text-sm">{t('library.tags.empty')}</Text>
            ) : (
              tags.map(tag => (
                <Option
                  key={tag.id}
                  testID={`library-tag-${tag.name}`}
                  selected={state.tagIds.includes(tag.id)}
                  onPress={() => onChange(toggleTag(state, tag.id))}
                >
                  {tag.name}
                </Option>
              ))
            )}
          </Section>

          {sheetFilterCount(state) > 0 && (
            <Button testID="library-filter-clear" variant="outline" onPress={() => onChange(clearSheetFilters(state))}>
              <Text>{t('library.clear')}</Text>
            </Button>
          )}
        </ScrollView>
      </View>
    </Modal>
  )
}
