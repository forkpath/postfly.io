import type { ReactNode } from 'react'
import type { LibraryFilterState } from './library-filter'
import type { Project, Tag } from '@libs/asset-contract'

import { Pressable, View } from 'react-native'

import { NO_PROJECT } from '@libs/asset-contract'
import { useTranslation } from '@libs/i18n'
import { cn } from '@libs/ui-core'
import { Text } from '@libs/ui-native'

import { Sheet } from '~/modules/common/layout/scaffold'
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
 * Library 的筛选面板（底部弹出的 Sheet）：加入时间、项目、标签。每次点选立即生效，列表在面板后面同步刷新；
 * 类型在列表上方的标签里选，搜索在搜索框里输，这里不重复。
 */
export function LibraryFilterSheet({ open, state, projects, tags, onChange, onClose }: LibraryFilterSheetProps) {
  const { t } = useTranslation('product')

  return (
    <Sheet
      open={open}
      onClose={onClose}
      testID="library-filter-sheet"
      title={t('library.filters.title')}
      primary={{ label: t('library.manage.done'), onPress: onClose, testID: 'library-filter-done' }}
      primaryFooterLabel={t('library.filters.show')}
      {...(sheetFilterCount(state) > 0 && {
        secondary: {
          label: t('library.clear'),
          onPress: () => onChange(clearSheetFilters(state)),
          testID: 'library-filter-clear'
        }
      })}
    >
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
      </ScrollView>
    </Sheet>
  )
}
