# Postfly Mobile 开发指南

本文档覆盖 macOS 环境下 Expo (React Native) 移动应用的完整开发流程：环境准备、开发调试、构建打包、发布上架。

---

## 目录

- [1. 环境准备](#1-环境准备)
  - [1.1 基础工具](#11-基础工具)
  - [1.2 iOS 环境](#12-ios-环境)
  - [1.3 Android 环境](#13-android-环境)
  - [1.4 EAS CLI](#14-eas-cli)
  - [1.5 环境检查与 Maestro](#15-环境检查与-maestro)
- [2. 账号与证书](#2-账号与证书)
  - [2.1 Apple Developer（iOS 必需）](#21-apple-developeriOS-必需)
  - [2.2 Expo / EAS 账号](#22-expo--eas-账号)
  - [2.3 Google Play Console（Android 发布）](#23-google-play-consoleandroid-发布)
- [3. 项目结构](#3-项目结构)
- [4. 开发](#4-开发)
  - [4.1 启动 Metro Dev Server](#41-启动-metro-dev-server)
  - [4.2 iOS 模拟器开发](#42-ios-模拟器开发)
  - [4.3 Android 模拟器开发](#43-android-模拟器开发)
  - [4.4 真机开发](#44-真机开发)
- [5. 调试](#5-调试)
- [6. 构建](#6-构建)
  - [6.1 开发构建（Development Build）](#61-开发构建development-build)
  - [6.2 预览构建（Preview Build）](#62-预览构建preview-build)
  - [6.3 走查用的测试包（TestFlight 与 Google Play 内部测试）](#63-走查用的测试包testflight-与-google-play-内部测试)
  - [6.4 生产构建（Production Build）](#64-生产构建production-build)
  - [6.5 本地构建](#65-本地构建)
- [7. 发布](#7-发布)
  - [7.1 OTA 热更新](#71-ota-热更新)
  - [7.2 提交到应用商店](#72-提交到应用商店)
- [8. 常用命令速查](#8-常用命令速查)
- [9. 常见问题](#9-常见问题)

---

## 1. 环境准备

### 1.1 基础工具

```bash
# Node.js >= 24，pnpm 使用根 package.json 的 packageManager 固定版本
node -v
pnpm -v
pnpm install --frozen-lockfile

# Watchman（可选，用于提高 Metro 文件监听效率）
brew install watchman
```

Watchman 不是编译必需项；未安装时 Metro 使用备用文件扫描/监听机制。大型仓库可能增加启动和监听开销。

### 1.2 iOS 环境

**必需**：macOS + Xcode

```bash
# 安装 Xcode（从 App Store 或 https://developer.apple.com/xcode/）
# 安装后运行：
sudo xcode-select --switch /Applications/Xcode.app
xcodebuild -runFirstLaunch

# 安装 Xcode Command Line Tools
xcode-select --install

# 安装 CocoaPods（iOS 依赖管理）
brew install cocoapods

# 验证选中的工具链、首次启动状态和 CocoaPods
xcodebuild -version
xcodebuild -checkFirstLaunchStatus
pod --version
xcrun simctl list devices  # 列出可用的 iOS 模拟器
```

CocoaPods 也可使用独立 Ruby 环境通过 `gem install cocoapods` 安装；用户目录安装需将 gem 的 bin 目录加入 PATH。
不要因 Homebrew 提示而删除 iOS 开发所需的 Xcode。安装方案见 [CocoaPods 官方指南](https://guides.cocoapods.org/using/getting-started.html)。

**模拟器**：通过 Xcode → Settings → Platforms / Components 安装需要的 iOS runtime；确认 `xcrun simctl list runtimes` 显示可用。
Xcode 版本与 iOS runtime 是独立配置。E2E 额外精确检查 `scripts/testing/mobile-tools.json` 指定的版本，普通环境检查通过不代表满足 E2E。

**真机**：需要 Apple Developer 账号（见第 2 节）。

### 1.3 Android 环境

```bash
# 安装 Android Studio
brew install --cask android-studio

# 首次打开 Android Studio，完成 Setup Wizard，确保安装：
#   - Android SDK Platform 36（当前 Expo / React Native 编译 SDK）
#   - Android SDK Build-Tools 36.0.0
#   - NDK 27.1.12297006 和 CMake 3.30.5
#   - Android SDK Command-line Tools（latest）
#   - Android SDK Platform-Tools
#   - Android Emulator
#   - 所需 System Image（模拟器系统镜像，与 SDK Platform 分开安装）
```

E2E 固定使用 Java 21。需要安装时，在终端执行一次：

```bash
brew install --cask temurin@21
```

配置环境变量（添加到 `~/.zshrc`，保留其他 JDK，通过 `JAVA_HOME` 和 `PATH` 切换）：

```bash
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"

export JAVA_HOME=$(/usr/libexec/java_home -v 21)
export PATH="$JAVA_HOME/bin:$PATH"
```

重新加载 shell 配置后验证：

```bash
java --version
```

当前编译工具版本来自锁定的 React Native，而不是机器上最新的 SDK。升级依赖后应重新核对这些版本；多个版本可并存。
`pnpm run doctor --mobile=android` 会读取已安装 React Native 的版本声明，检查所需组件。

**模拟器**：Android Studio → SDK Manager → Show Package Details 安装 System Image，再通过 Device Manager 创建 Virtual Device。
Intel 选择 `x86_64`，Apple Silicon 选择 `arm64-v8a`。普通开发可选择兼容系统；E2E 镜像 API、variant 和 revision 以 `scripts/testing/mobile-tools.json` 为准。
镜像修订号读取对应目录的 `source.properties` 中 `Pkg.Revision`，不能从 API 级别推算。

macOS 使用内建 Hypervisor.Framework，无需安装 HAXM/Windows AEHD。验证：

```bash
"$ANDROID_HOME/emulator/emulator" -accel-check
```

参见 [Android 模拟器加速文档](https://developer.android.com/studio/run/emulator-acceleration)。

**真机**：USB 连接 → 开启开发者模式 → 开启 USB 调试。无需付费账号即可在真机调试。

### 1.4 EAS CLI

```bash
# 全局安装 EAS CLI（Expo Application Services）
npm install -g eas-cli

# 验证
eas --version
```

---

### 1.5 环境检查与 Maestro

从仓库根目录运行：

```bash
pnpm run doctor --mobile                 # 原生编译工具，不要求 Docker 或后端 .env
pnpm run doctor --mobile=android         # 仅 Android
pnpm run doctor --mobile=ios             # 仅 iOS（macOS）
pnpm run doctor --mobile --e2e           # 额外检查固定 Maestro、Java、镜像、Xcode 和 runtime
```

默认 `pnpm run doctor` / `pnpm run doctor --running` 仍检查 Web/服务环境。移动端模式不与 `--running` 混用。
Watchman 和 EAS CLI 不属于本地原生编译必需项；使用 EAS 云构建时另外确认 `eas --version`。
检查只读取环境，不安装组件、不启动模拟器，也不代表原生构建或设备测试通过。

**Maestro 不会随 `pnpm install` 安装。** 根项目的 postinstall 仅安装 Git hooks。设备 E2E 前单独运行：

```bash
node scripts/testing/install-maestro.mjs
pnpm run doctor --mobile=android --e2e
pnpm nx run mobile:e2e:android
# iOS 使用 --mobile=ios 和 mobile:e2e:ios
```

安装脚本读取固定版本与 SHA-256，下载到 `.cache/testing-tools` 并校验，不更改系统 Maestro。
已有同版本可设置 `POSTFLY_MAESTRO_BIN`。完整测试约定见 [移动端 E2E 指南](../../docs/development/testing-mobile.md)。
本机工具版本与固定配置不匹配时检查会失败；不要为消除检查错误而跳过真实编译或设备测试。

## 2. 账号与证书

### 2.1 Apple Developer（iOS 必需）

| 场景                   | 是否需要付费账号 ($99/年)           |
| ---------------------- | ----------------------------------- |
| iOS **模拟器**开发调试 | 不需要                              |
| iOS **真机**开发调试   | 需要免费 Apple ID（Xcode 自动签名） |
| TestFlight 内测分发    | **需要**付费账号                    |
| App Store 上架发布     | **需要**付费账号                    |

**免费 Apple ID 真机调试**：Xcode → Settings → Accounts → 添加你的 Apple ID → 在项目签名中选择 Personal Team。限制：每 7 天需重新签名，最多 3 个设备。

**付费开发者账号注册**：https://developer.apple.com/programs/enroll/

### 2.2 Expo / EAS 账号

EAS 用于云端构建和 OTA 更新。

```bash
# 注册（免费，可在 https://expo.dev/signup）
eas login

# 关联项目（首次执行一次）
cd apps/mobile
eas init
```

**EAS 免费额度**：每月 15 次 iOS 构建 + 15 次 Android 构建。超出需付费套餐。

如果只用本地构建（`npx expo run:ios` / `npx expo run:android`），可以完全不用 EAS。

### 2.3 Google Play Console（Android 发布）

仅在提交到 Google Play 时需要。注册费 $25（一次性）。

https://play.google.com/console/signup

---

## 3. 项目结构

```
apps/mobile/
├── app.config.ts          # Expo 动态配置（bundleId, plugins 等）
├── eas.json               # EAS Build 构建配置（dev/preview/production）
├── metro.config.js         # Metro 打包器配置（monorepo 适配）
├── project.json           # Nx 项目元数据
├── tsconfig.json          # TypeScript 配置
├── package.json           # 依赖（Expo 生态独立管理）
└── src/
    ├── app/               # Expo Router 文件路由
    │   ├── _layout.tsx    # 根布局
    │   ├── index.tsx      # 入口/启动页
    │   ├── (setup)/       # 未登录流程（welcome, auth）
    │   └── (app)/         # 已登录流程（dashboard）
    └── lib/               # 工具模块
        ├── auth.ts        # 认证客户端
        ├── providers.tsx  # 全局 Provider 组合
        ├── env.ts         # 环境变量
        └── mobile-integrations.tsx  # 平台集成与适配器注册
```

---

## 4. 开发

### 4.1 启动 Metro Dev Server

```bash
# 从项目根目录
pnpm dev:mobile          # = nx run mobile:start

# 或直接在 apps/mobile 目录
pnpm dev                 # = expo start --clear
```

启动后终端会显示交互菜单，按对应按键选择平台：

- `i` — 打开 iOS 模拟器
- `a` — 打开 Android 模拟器
- `r` — 重新加载
- `j` — 打开 React DevTools

### 4.2 iOS 模拟器开发

```bash
# 方式 1：启动 dev server 后按 i
pnpm dev:mobile

# 方式 2：直接启动并打开 iOS 模拟器
pnpm dev:mobile:ios      # = nx run mobile:run-ios

# 方式 3：Expo CLI
cd apps/mobile && npx expo start --ios
```

首次运行会在模拟器上安装 Expo Go 或 Development Build。

### 4.3 Android 模拟器开发

```bash
# 先启动 Android 模拟器（通过 Android Studio Device Manager）

# 方式 1：启动 dev server 后按 a
pnpm dev:mobile

# 方式 2：直接启动
pnpm dev:mobile:android  # = nx run mobile:run-android
```

### 4.4 真机开发

本节按 **Xcode 26.5** 核对（Expo SDK 58 要求 Xcode 26.4 及以上）。

#### 版本兼容（Expo SDK 58 / React Native 0.88）

| 项目            | 要求                                                    | 说明                                                                              |
| --------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Xcode           | 26.4 及以上，本项目按 26.5 验证                         | `pnpm run doctor --mobile=ios` 会检查；E2E 精确固定为 `mobile-tools.json` 的 26.5 |
| iOS 部署目标    | 16.4                                                    | Expo 默认值，prebuild 生成的工程与 Podfile 均为 16.4，无需手动设置                |
| iPhone 系统版本 | 16.4 ~ 26.x                                             | Xcode 26.5 官方设备支持到 iOS 26.5；**iOS 27 真机需要 Xcode 27**，doctor 会提示   |
| 依赖管理        | CocoaPods（默认，使用预编译 React Native 与 Expo 模块） | 无需 SPM；首次 `pod install` 下载预编译包                                         |
| Android         | compileSdk 37 / targetSdk 36 / Android 7+；JDK 17+      | 真机无需付费账号                                                                  |

#### iOS 真机

一次性准备：

1. USB 连接 iPhone，iPhone → 设置 → 隐私与安全性 → 开发者模式 → 打开并重启，然后信任此电脑。
2. Xcode → Settings → Accounts 登录 Apple ID，记下 Team ID（Membership 页面，10 位字符）。
3. 在仓库根 `.env` 配置签名（`pnpm dev:mobile:ios` 会读取根 `.env`）：

```bash
# 付费 Apple Developer 账号：只需 Team ID
APPLE_TEAM_ID=ABCDE12345

# 免费 Apple ID（Personal Team）：Bundle ID 全局唯一，需要换成自己的
APPLE_TEAM_ID=ABCDE12345
POSTFLY_IOS_BUNDLE_ID=com.yourname.postfly
```

`APPLE_TEAM_ID` 同时用于桌面端 macOS 公证，两者使用同一个 Apple 开发团队。Personal Team 模式会去掉 `com.apple.developer.applesignin` 权限，此时 Apple 登录按钮无法使用，其余登录方式不受影响。

运行：

```bash
pnpm run doctor --mobile=ios   # 检查 Xcode、CocoaPods，以及已连接 iPhone 的系统版本
pnpm dev:mobile:ios            # = expo run:ios --device，选择你的 iPhone
pnpm build:mobile:ios          # Release 配置装到真机（内嵌 JS，不连 Metro）
```

`ios/` 由 prebuild 生成且不入库。修改签名变量、`app.config.ts` 或原生依赖后，需要重新生成：

```bash
cd apps/mobile && npx expo prebuild --platform ios --clean
```

首次在 iPhone 上打开需到 设置 → 通用 → VPN 与设备管理 中信任开发者证书（免费 Apple ID 每 7 天需重新安装）。

#### Android 真机

1. 手机 → 开发者选项 → 开启 USB 调试，USB 连接后允许调试授权。
2. 检查环境与设备：

```bash
pnpm run doctor --mobile=android
adb devices
pnpm dev:mobile:android        # = expo run:android --device
pnpm build:mobile:android      # Release 变体装到真机
```

Debug 构建允许 HTTP 明文访问开发机；Release 构建不允许，需使用 HTTPS 地址。

#### 真机访问本地后端

- 手机与 Mac 连接同一局域网。`EXPO_PUBLIC_API_BASE_URL` 留空或填 `http://localhost:8000` 时，开发构建会把 `localhost` 换成 Metro 所在主机的 IP（手机上的 `localhost` 是手机自己），这样本机起的 Engine 不用改配置就能连上。
- 不想在本机起后端时，把 `apps/mobile/.env` 里的 `EXPO_PUBLIC_API_BASE_URL` 和 `EXPO_PUBLIC_SITE_URL` 填成 `https://yambalucy.com`，开发构建就直接连 staging。改 `.env` 后要重启 `npx expo start --dev-client --clear`。
- macOS 防火墙需允许 Node 接收传入连接；iOS 首次启动会请求“本地网络”权限，必须允许。
- Release 构建不连接 Metro，使用 `EXPO_PUBLIC_API_BASE_URL`，应填写手机可访问的地址。

#### 常见真机问题

| 现象                                                | 处理                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------ |
| `Signing for "Postfly" requires a development team` | 配置 `APPLE_TEAM_ID` 后执行 `expo prebuild --platform ios --clean`       |
| `Failed to register bundle identifier`              | Bundle ID 已被其他 Team 占用，设置 `POSTFLY_IOS_BUNDLE_ID`               |
| Xcode 提示设备系统版本不受支持                      | iPhone 系统比 Xcode 新（如 iOS 27 配 Xcode 26.5），升级 Xcode 或换设备   |
| 构建缓存异常                                        | 删除 `apps/mobile/ios` 与 `~/Library/Developer/Xcode/DerivedData` 后重试 |

---

## 5. 调试

### React DevTools

```bash
# 启动 dev server 后按 j，或单独安装
npx react-devtools
```

### Console 日志

- Metro 终端直接输出 `console.log`
- iOS 模拟器：Xcode → Debug → Open System Log
- Android：`adb logcat *:S ReactNative:V ReactNativeJS:V`

### 网络请求调试

- React Native Debugger 或 Flipper
- `console.log` 在 Metro 终端可见
- 开发时 API 地址通过 `EXPO_PUBLIC_API_BASE_URL` 环境变量配置（见 `eas.json`）

### TypeScript 类型检查

```bash
pnpm verify:mobile       # = nx run mobile:typecheck && nx run mobile:export
```

---

## 6. 构建

`pnpm verify:mobile` 和 `pnpm nx run mobile:build` 验证的是类型/JS 导出链路，不生成 APK、AAB 或 iOS 原生应用。
原生构建需执行下方本地或 EAS 构建命令；E2E 则另行编译测试 Release 应用并在设备上执行 Maestro。

项目通过 `eas.json` 定义了四个构建配置：

| Profile       | 用途                       | 分发方式                                       |
| ------------- | -------------------------- | ---------------------------------------------- |
| `development` | 开发调试（含 DevTools）    | 内部（Ad Hoc / APK）                           |
| `preview`     | 内测 / QA 测试             | 内部（Ad Hoc / APK）                           |
| `staging`     | 走查用的测试包，连测试环境 | TestFlight 内部测试 / Google Play 内部测试轨道 |
| `production`  | 正式发布                   | App Store / Google Play                        |

### 6.1 开发构建（Development Build）

包含完整的开发者工具（DevMenu, Inspector, DevTools）。安装到设备后可连接到本地 Metro dev server 进行实时开发。

```bash
# iOS（需要 Apple Developer 账号）
eas build --profile development --platform ios

# Android
eas build --profile development --platform android

# 双平台同时构建
eas build --profile development --platform all
```

### 6.2 预览构建（Preview Build）

接近生产环境的构建，用于内部测试。不含开发者工具。

```bash
# iOS — 生成 .ipa
eas build --profile preview --platform ios

# Android — 生成 .apk（可直接安装）
eas build --profile preview --platform android
```

EAS 云端的 Android 包只含 `arm64-v8a` 和 `armeabi-v7a` 两个 ABI（真机够用，x86 模拟器装不了），并把 Gradle 并行任务数限制为 2：默认的构建机只有 16 GB 内存，四个 ABI 一起编译 C++ 时会被系统杀进程。配置在 `app.config.ts` 的 `isEasBuild` 处，本地 `expo run:android` 不受影响。

### 6.3 走查用的测试包（TestFlight 与 Google Play 内部测试）

`staging` 配置打出的包连的是测试环境（`https://yambalucy.com`），通过商店的内部测试渠道安装到真机，不需要逐台登记设备。

第一次需要准备（都在你自己的账号里完成，密码和验证码不要交给别人）：

- **Apple**：在 App Store Connect 里新建 App，Bundle ID 选 `io.postfly.mobile`；第一次构建时 EAS 会要求登录 Apple 账号来生成证书和描述文件（含分享扩展和 App Group）。
- **Google**：Google Play 开发者账号；在 Play Console 里新建应用，包名 `io.postfly.mobile`。Google 要求每个应用的第一个包在 Play Console 里手动上传，之后才能用命令提交。之后的提交需要一个服务账号密钥，按 `eas submit` 的提示上传到 EAS，不要放进仓库。
- **推送**：要在测试包里收到推送，还需要 D-050 列出的推送凭据。

```bash
cd apps/mobile

# iOS：构建后提交到 TestFlight，在 App Store Connect 的 TestFlight 里把自己加为内部测试员
eas build --profile staging --platform ios
eas submit --profile staging --platform ios --latest

# Android：构建 .aab；第一个包在 Play Console 的「内部测试」里手动上传，之后用下面的命令
eas build --profile staging --platform android
eas submit --profile staging --platform android --latest
```

`eas submit` 提交到 Google Play 时是草稿状态的内部测试版本，需要在 Play Console 里点发布，测试员才收得到。构建号由 EAS 自动递增。

### 6.4 生产构建（Production Build）

用于提交到应用商店的最终构建。

```bash
# 从仓库根目录触发 EAS production 构建
pnpm release:mobile:ios
pnpm release:mobile:android

# 等价的 EAS CLI 命令
eas build --profile production --platform ios
eas build --profile production --platform android
```

### 6.5 本地构建

不依赖 EAS 云端，在本机执行构建（需要完整的原生开发环境）：

```bash
# 从仓库根目录执行本地 Release 构建
pnpm build:mobile:ios
pnpm build:mobile:android

# 等价的 Expo CLI 命令（在 apps/mobile 目录执行）
cd apps/mobile
npx expo run:ios --configuration Release
npx expo run:android --variant release
```

也可通过 Nx：

```bash
pnpm nx run mobile:prebuild
pnpm nx run mobile:run-ios:release
pnpm nx run mobile:run-android:release
```

---

## 7. 发布

### 7.1 OTA 热更新

通过 EAS Update 推送 JS 层更新，用户无需重新下载应用。

```bash
# 推送更新到 preview channel
eas update --branch preview --message "fix: 修复登录页样式"

# 推送更新到 production channel
eas update --branch production --message "fix: 修复数据加载问题"
```

限制：OTA 只能更新 JS/资源层，不能更新原生代码（新增原生模块需要重新构建）。

### 7.2 提交到应用商店

```bash
# 提交最近一次 production 构建到 App Store Connect
eas submit --platform ios

# 提交到 Google Play Console
eas submit --platform android
```

或通过 Nx：

```bash
nx run mobile:submit
```

首次提交前需要：

- **iOS**：在 App Store Connect 创建 App 记录（bundleId: `io.postfly.mobile`）
- **Android**：在 Google Play Console 创建应用

---

## 8. 常用命令速查

所有命令从 **项目根目录** 执行：

| 操作                        | 命令                                              |
| --------------------------- | ------------------------------------------------- |
| 启动 dev server             | `pnpm dev:mobile`                                 |
| iOS 本机开发运行            | `pnpm dev:mobile:ios`                             |
| Android 本机开发运行        | `pnpm dev:mobile:android`                         |
| iOS 本机 Release 构建       | `pnpm build:mobile:ios`                           |
| Android 本机 Release 构建   | `pnpm build:mobile:android`                       |
| iOS EAS production 构建     | `pnpm release:mobile:ios`                         |
| Android EAS production 构建 | `pnpm release:mobile:android`                     |
| 类型检查                    | `pnpm nx run mobile:typecheck`                    |
| 导出验证                    | `pnpm nx run mobile:export`                       |
| 完整验证                    | `pnpm verify:mobile`                              |
| 生成原生项目                | `pnpm nx run mobile:prebuild`                     |
| EAS 开发构建                | `eas build --profile development --platform all`  |
| OTA 更新                    | `eas update --branch production --message "描述"` |
| 提交商店                    | `pnpm nx run mobile:submit`                       |
| 安装依赖                    | `pnpm add <pkg> --filter mobile`                  |
| 查看项目 targets            | `pnpm nx show project mobile`                     |

---

## 9. 常见问题

### Metro 启动报错 "Unable to resolve module"

```bash
# 清除 Metro 缓存
cd apps/mobile && npx expo start --clear
```

### iOS 模拟器构建失败

```bash
# 重新安装 Pod 依赖
cd apps/mobile/ios && pod install --repo-update

# 或重新生成原生项目
cd apps/mobile && npx expo prebuild --clean
```

### Android 模拟器未检测到

```bash
# 确认 adb 可用
adb devices
# 如果为空，重启 adb
adb kill-server && adb start-server
```

### 真机调试 "Untrusted Developer"

iOS → 设置 → 通用 → VPN与设备管理 → 信任开发者证书。

### monorepo 依赖解析问题

```bash
# 确保 workspace 依赖已安装
pnpm install

# 添加新的 Expo 兼容依赖
cd apps/mobile && npx expo install <package-name>
```

`expo install` 会自动选择与当前 Expo SDK 兼容的版本。
