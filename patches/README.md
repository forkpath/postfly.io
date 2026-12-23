# Dependency patches

## React Native 0.88 header imports

React Native 0.88 ships a prebuilt `React.xcframework` whose headers resolve only as
`<React/...>` (there is no header map or VFS overlay for quoted imports). Expo SDK 58
uses that prebuilt core, so quoted imports such as `#import "RCTBridge.h"` fail with
`'RCTBridge.h' file not found`.

- `react-native-ios-context-menu@3.2.1.patch` rewrites its two `#import "RCTBridge.h"`
  lines to `<React/RCTBridge.h>`.
- `react-native-ios-utilities@5.2.0.patch` (below) also rewrites `RCTBridge.h`,
  `RCTAppDelegate.h` and `RCTFollyConvert.h` to their `<React/...>` form. The prebuilt
  `React` Swift module also no longer exposes `RCTImageLoaderWithAttributionProtocol`, so
  the deprecated `RNIImageRemoteURLMaker.swift` calls the `ImageLoader` module through a
  local `@objc` protocol with the same `loadImageWithURLRequest:callback:` selector.
  The prebuilt core is also built with `RCT_REMOVE_LEGACY_ARCH`, which removes
  `RCTSurfacePresenterBridgeAdapter`; the patch compiles out the bridge-adapter lookups in
  `UIApplication+RNIHelpers.mm` and `UIView+RNIPaperHelpers.mm` for React Native 0.88 and later
  (they return `nil` / fall back to `RCTBridge.currentBridge`). Expo's app delegate is not
  `RCTAppDelegate`, so these lookups never found an adapter in this app anyway.
  `RCTCxxBridge` is no longer declared either, so `RNIUtilitiesModule.mm` reads the bridge's
  `runtime` through `objc_msgSend` after a `respondsToSelector:` check.

Both are the latest published versions (2026-12-05). Remove these hunks when a published
version uses framework-style imports, after the iOS Release build and simulator E2E suite pass.

## react-native-ios-context-menu 3.2.1 and the iOS 27 SDK

EAS Build's default image uses Xcode 27.1 (iOS 27.1 SDK). That SDK marks `UIAction.subtitle`
as available from iOS 16.0, while `RNIMenuActionItem.swift` guards the assignment with
`#available(iOS 15.0, *)` and the pod's deployment target is React Native's 15.1 minimum, so
the archive fails with `'subtitle' is only available in iOS 16.0 or newer`. Xcode 26.5 accepts
the same code. The patch raises that one check to iOS 16.0; the app's own deployment target is
16.4, so behaviour does not change. Remove the hunk when a published version builds with Xcode 27.

## uniwind 1.6.3

Uniwind's Metro resolver redirects app imports of `react-native` to `uniwind/components`, which
re-exports React Native by name. 1.6.3 (and 1.14.0, the latest on 2026-12-05) does not list the
exports React Native 0.88 added, such as `AssetRegistry`; expo-asset 58 imports it from
`react-native`, so font loading failed and the splash screen never hid on device. The patch
forwards the 14 missing names in `src/components/index.ts` (the `react-native` export condition
Metro uses) and the two `dist` builds. `apps/mobile/tests/uniwind-components.spec.ts` fails when
any React Native export is missing again. Remove the patch once a published uniwind forwards them.

## react-native-ios-utilities 5.2.0

The iOS Release build with Expo 57 / React Native 0.86 fails to link
`_OBJC_CLASS_$_RCTRootContentView`. The library statically references a legacy
class that the prebuilt React Native binary does not contain.

This patch is the exact Swift change from upstream commit
[`dbc4ae1`](https://github.com/dominicstop/react-native-ios-utilities/commit/dbc4ae1f1a9eb7a4d6ebd0aa1c1a2b8fe6676b7c)
and resolves the optional class dynamically. It preserves the existing lookup
when the class is present. pnpm applies the patch during frozen-lockfile installs;
there is no CI-only source rewrite.

On 2026-09-29, upstream tags 5.2.1 with this fix, but the npm registry returns 404
for that version. Remove the patch when a published pinned version includes the
fix, after passing the iOS Release build and simulator E2E suite again.

## nestjs-i18n 10.8.5

NestJS 12 ships ESM only, and `@nestjs/common` 12's exports map resolves
`@nestjs/common/interfaces` to a file that does not exist. The type declaration
`dist/interfaces/i18n-options.interface.d.ts` imports `ModuleMetadata` and the
provider types from that subpath, so `I18nModule.forRootAsync` options collapse
to `any` and fail typecheck. The patch imports the same types from
`@nestjs/common`. Runtime code is unchanged.

Remove the patch when a nestjs-i18n release imports from the package root, after
`server-nest:typecheck` and the engine build pass without it.

## @wxt-dev/auto-icons 1.1.2

The module creates `<outDir>/icons` with `mkdir(...)` but does not wait for it before writing
the first icon. When the write wins the race the extension build fails with
`icons/128.png: unable to open for write ... No such file or directory` (seen in CI on
2026-12-20 in `extension:build-edge`). The patch adds the missing `await`; nothing else changes.

Remove the patch when a published version awaits the directory, after `extension:build` passes.
