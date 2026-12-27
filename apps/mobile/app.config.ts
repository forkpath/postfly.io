import type { ConfigContext, ExpoConfig } from 'expo/config'
import type { ConfigPlugin } from 'expo/config-plugins'

import { withGradleProperties } from 'expo/config-plugins'

// A separate installed app keeps device tests away from real accounts and OTA.
const isE2E = process.env.POSTFLY_MOBILE_E2E === 'true'

// EAS 的 Android 构建机只有 4 核 16 GB。四个 ABI 的 C++（Skia、worklets 等）与
// Kotlin 编译并行时内存不够，clang 会被系统杀掉（构建 1cec2874）。云端构建只出
// 真机用的两个 ARM ABI，并把 Gradle 并行任务数限制为 2；本地构建不受影响。
//
// 开发版（development 配置）是调试构建，C++ 不优化并带调试信息，占用内存更多：同样的
// 设置下 Gradle 进程本身被系统结束（构建 4e25ba3d、d664d97a，D-064）。开发版只装在自己
// 的真机上，所以只出 arm64，并且一次只跑一个任务。
//
// 即使这样，Skia 的调试编译仍然单独把内存用尽（构建 cd803df6，D-066）。Skia 和依赖它的
// 图表库在 App 里没有任何代码使用，已从依赖中移除；以后要加回来，先解决开发版的构建内存。
const isEasBuild = process.env.EAS_BUILD === 'true'
const isEasDevelopmentBuild = isEasBuild && process.env.EAS_BUILD_PROFILE === 'development'
const EAS_ANDROID_ARCHS = isEasDevelopmentBuild ? ['arm64-v8a'] : ['arm64-v8a', 'armeabi-v7a']
const EAS_GRADLE_MAX_WORKERS = isEasDevelopmentBuild ? '1' : '2'

const withEasGradleWorkerLimit: ConfigPlugin = expoConfig =>
  withGradleProperties(expoConfig, gradleConfig => {
    const key = 'org.gradle.workers.max'
    gradleConfig.modResults = gradleConfig.modResults.filter(item => !(item.type === 'property' && item.key === key))
    gradleConfig.modResults.push({ type: 'property', key, value: EAS_GRADLE_MAX_WORKERS })
    return gradleConfig
  })

// Expo project @forkpath/postfly. The id is public; the env vars only exist so a
// fork can point at its own project.
const EAS_PROJECT_ID = process.env.EXPO_PUBLIC_EAS_PROJECT_ID || '9bffb288-9b9d-4e4f-ac56-ce7698974bad'

// Device signing for `expo run:ios --device`, using the same Apple team as the
// desktop notarization. A free Apple ID (Personal Team) usually needs its own
// bundle identifier, as identifiers are unique per team.
const iosTeamId = process.env.APPLE_TEAM_ID || undefined
const iosBundleId = isE2E ? 'io.postfly.mobile.e2e' : process.env.POSTFLY_IOS_BUNDLE_ID || 'io.postfly.mobile'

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
  owner: 'forkpath',
  scheme: isE2E ? 'postfly-e2e' : 'postfly',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './public/images/icon/ios.png',
  userInterfaceStyle: 'automatic',
  assetBundlePatterns: ['**/*'],
  platforms: ['ios', 'android'],
  updates: {
    enabled: !isE2E,
    url: process.env.EXPO_PUBLIC_EAS_UPDATES_URL || `https://u.expo.dev/${EAS_PROJECT_ID}`
  },
  ios: {
    bundleIdentifier: iosBundleId,
    ...(iosTeamId && { appleTeamId: iosTeamId }),
    supportsTablet: true,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      ...(isE2E && { NSAppTransportSecurity: { NSAllowsLocalNetworking: true } })
    }
  },
  android: {
    package: isE2E ? 'io.postfly.mobile.e2e' : 'io.postfly.mobile',
    // Firebase 配置文件：有它 Android 才拿得到推送地址。文件不进仓库，由 EAS 的文件型环境变量提供。
    ...(process.env.GOOGLE_SERVICES_JSON && { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }),
    adaptiveIcon: {
      monochromeImage: './public/images/icon/android/monochrome.png',
      foregroundImage: './public/images/icon/android/adaptive.png',
      backgroundColor: '#313C21'
    }
  },
  extra: {
    eas: {
      projectId: EAS_PROJECT_ID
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
    [
      'expo-image-picker',
      {
        photosPermission: 'Postfly uses your photo library so you can add photos and videos to your library.',
        cameraPermission: 'Postfly uses the camera so you can take photos and videos and add them to your library.',
        microphonePermission: 'Postfly uses the microphone to record sound for your videos and audio recordings.'
      }
    ],
    [
      'expo-sharing',
      {
        // Other apps can share photos, videos, audio, files, links and text to Postfly (C-3.1 to C-3.3).
        ios: {
          enabled: true,
          activationRule: {
            supportsImageWithMaxCount: 20,
            supportsMovieWithMaxCount: 5,
            supportsFileWithMaxCount: 10,
            supportsWebUrlWithMaxCount: 1,
            supportsWebPageWithMaxCount: 1,
            supportsText: true
          }
        },
        android: {
          enabled: true,
          singleShareMimeTypes: ['image/*', 'video/*', 'audio/*', 'text/plain'],
          multipleShareMimeTypes: ['image/*', 'video/*', 'audio/*']
        }
      }
    ],
    [
      'expo-audio',
      {
        microphonePermission: 'Postfly uses the microphone to record sound for your videos and audio recordings.',
        // Recording and listening back happen with the app open; no background audio service is declared.
        enableBackgroundPlayback: false,
        enableBackgroundRecording: false
      }
    ],
    // 任务完成的推送（M1.4-D5）。Android 的通知图标与颜色用默认值。
    'expo-notifications',
    'expo-web-browser',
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
          ...(isEasBuild && { buildArchs: EAS_ANDROID_ARCHS }),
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
    ['expo-splash-screen', SPLASH],
    ...(isEasBuild ? [withEasGradleWorkerLimit] : [])
  ]
})
