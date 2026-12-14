import type { ConfigContext, ExpoConfig } from 'expo/config'

import { createRunOncePlugin } from 'expo/config-plugins'

// A separate installed app keeps device tests away from real accounts and OTA.
const isE2E = process.env.POSTFLY_MOBILE_E2E === 'true'

// Device signing for `expo run:ios --device`, using the same Apple team as the
// desktop notarization. A free Apple ID (Personal Team) cannot sign the Sign in
// with Apple capability, so that mode drops it and usually needs its own bundle
// identifier, as identifiers are unique per team.
const iosTeamId = process.env.APPLE_TEAM_ID || undefined
const isPersonalTeam = process.env.POSTFLY_IOS_PERSONAL_TEAM === 'true'
const iosBundleId = isE2E ? 'io.postfly.mobile.e2e' : process.env.POSTFLY_IOS_BUNDLE_ID || 'io.postfly.mobile'

// Prebuild applies expo-apple-authentication's plugin automatically once the
// package is installed. Recording it as already applied skips its entitlement.
const withoutAppleSignIn = createRunOncePlugin(config => config, 'expo-apple-authentication')

// 品牌色：晨光 background #EEEDE8，夜空 background #0A0B0A（docs/brand/README.md）
const SPLASH = {
  imageWidth: 150,
  image: './public/images/splash/splash.png',
  backgroundColor: '#EEEDE8',
  dark: {
    image: './public/images/splash/splash-dark.png',
    backgroundColor: '#0A0B0A'
  }
} as const

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: isE2E ? 'Postfly E2E' : 'Postfly',
  slug: 'postfly',
  scheme: isE2E ? 'postfly-e2e' : 'postfly',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './public/images/icon/ios.png',
  userInterfaceStyle: 'automatic',
  assetBundlePatterns: ['**/*'],
  platforms: ['ios', 'android'],
  updates: {
    enabled: !isE2E,
    url: process.env.EXPO_PUBLIC_EAS_UPDATES_URL ?? 'https://u.expo.dev/placeholder'
  },
  ios: {
    bundleIdentifier: iosBundleId,
    ...(iosTeamId && { appleTeamId: iosTeamId }),
    supportsTablet: true,
    usesAppleSignIn: !isPersonalTeam,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      ...(isE2E && { NSAppTransportSecurity: { NSAllowsLocalNetworking: true } })
    }
  },
  android: {
    package: isE2E ? 'io.postfly.mobile.e2e' : 'io.postfly.mobile',
    adaptiveIcon: {
      monochromeImage: './public/images/icon/android/monochrome.png',
      foregroundImage: './public/images/icon/android/adaptive.png',
      backgroundColor: '#313C21'
    }
  },
  extra: {
    eas: {
      projectId: process.env.EXPO_PUBLIC_EAS_PROJECT_ID ?? ''
    }
  },
  experiments: {
    tsconfigPaths: true,
    typedRoutes: true
  },
  runtimeVersion: {
    policy: 'appVersion'
  },
  plugins: [
    'expo-router',
    '@sentry/react-native',
    'expo-font',
    'expo-image',
    'expo-secure-store',
    'expo-image-picker',
    'expo-web-browser',
    isPersonalTeam ? withoutAppleSignIn : 'expo-apple-authentication',
    '@react-native-google-signin/google-signin',
    'expo-localization',
    [
      'expo-build-properties',
      {
        ios: {
          // Google Sign-In's Swift AppCheck dependency needs module maps when
          // Expo's default static-library linkage is used.
          extraPods: [
            { name: 'GoogleUtilities', modular_headers: true },
            { name: 'RecaptchaInterop', modular_headers: true }
          ]
        },
        android: {
          enableProguardInReleaseBuilds: true,
          ...(isE2E && { usesCleartextTraffic: true }),
          extraProguardRules: '-keep public class com.horcrux.svg.** {*;}',
          allowBackup: false
        }
      }
    ],
    [
      'expo-tracking-transparency',
      {
        userTrackingPermission: 'This identifier will be used to deliver personalized ads to you.'
      }
    ],
    ['expo-splash-screen', SPLASH]
  ]
})
