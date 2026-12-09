import type { ConfigContext, ExpoConfig } from 'expo/config'

// A separate installed app keeps device tests away from real accounts and OTA.
const isE2E = process.env.POSTFLY_MOBILE_E2E === 'true'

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
    bundleIdentifier: isE2E ? 'io.postfly.mobile.e2e' : 'io.postfly.mobile',
    supportsTablet: true,
    usesAppleSignIn: true,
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
      backgroundColor: '#E4E9D5'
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
    'expo-apple-authentication',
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
