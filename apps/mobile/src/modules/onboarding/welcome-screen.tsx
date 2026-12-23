import { router } from 'expo-router'
import { View } from 'react-native'

import { useTranslation } from '@libs/i18n'
import {
  Button,
  Slider,
  SliderList,
  SliderListItem,
  SliderPaginationDot,
  SliderPaginationDots,
  Text
} from '@libs/ui-native'

import { pathsConfig } from '~/config/paths'
import { SafeAreaView } from '~/modules/common/styled'
import { OnboardingAnimation } from '~/modules/onboarding/animations'
import { ONBOARDING_PAGES } from '~/modules/onboarding/pages'
import { WIDTH } from '~/utils/device'

/**
 * First screen for someone who is not signed in. Swiping moves through the pages; each has one
 * animation, a title and one sentence, so there is a single thing to look at. The two actions stay
 * in place on every page.
 */
export const WelcomeScreen = () => {
  const { t } = useTranslation(['common', 'auth'])

  return (
    <View className="bg-background flex-1 pt-2 pb-4">
      <SafeAreaView className="bg-background flex-1">
        <Slider threshold={WIDTH} className="gap-6">
          <SliderList
            data={ONBOARDING_PAGES}
            keyExtractor={page => page}
            renderItem={({ item: page, index }) => (
              <SliderListItem
                testID={`onboarding-page-${page}`}
                className="flex-1 items-center justify-center gap-12 px-8"
                style={{ width: WIDTH }}
                index={index}
              >
                <OnboardingAnimation page={page} />

                <View className="max-w-sm gap-3">
                  <Text role="heading" className="font-sans-bold text-center text-3xl tracking-tighter">
                    {t(`onboarding.${page}.title`)}
                  </Text>
                  <Text className="text-muted-foreground text-center text-base leading-snug">
                    {t(`onboarding.${page}.description`)}
                  </Text>
                </View>
              </SliderListItem>
            )}
          />
          <SliderPaginationDots>
            {ONBOARDING_PAGES.map((page, index) => (
              <SliderPaginationDot key={page} index={index} className="h-1.5" />
            ))}
          </SliderPaginationDots>
        </Slider>

        <View className="gap-2 px-6 pt-8">
          <Button testID="welcome-register" size="lg" onPress={() => router.navigate(pathsConfig.setup.auth.register)}>
            <Text>{t('getStarted')}</Text>
          </Button>

          <Button
            testID="welcome-login"
            variant="ghost"
            size="lg"
            onPress={() => router.navigate(pathsConfig.setup.auth.login)}
          >
            <Text>{t('onboarding.signIn')}</Text>
          </Button>
        </View>
      </SafeAreaView>
    </View>
  )
}
