# Dependency patches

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

## query-string 7.1.3

expo-router 57 depends on query-string 7, which requires decode-uri-component
0.2.2 ([GHSA-qr28-fpjm-wq7f](https://github.com/advisories/GHSA-qr28-fpjm-wq7f)).
The fixed decode-uri-component 0.5.x is ESM-only, so this CommonJS release cannot
`require` it from Metro, Jest or Node.

The patch inlines the decode-uri-component 0.5.1 decoder (MIT) into `index.js`,
and the `'query-string@7>decode-uri-component': '-'` override removes the
vulnerable dependency from the lockfile. Remove both with the Expo SDK 58 upgrade:
expo-router 58 no longer depends on query-string. Re-run `mobile:export` and the
mobile test suites after removing it.

## nestjs-i18n 10.8.5

NestJS 12 ships ESM only, and `@nestjs/common` 12's exports map resolves
`@nestjs/common/interfaces` to a file that does not exist. The type declaration
`dist/interfaces/i18n-options.interface.d.ts` imports `ModuleMetadata` and the
provider types from that subpath, so `I18nModule.forRootAsync` options collapse
to `any` and fail typecheck. The patch imports the same types from
`@nestjs/common`. Runtime code is unchanged.

Remove the patch when a nestjs-i18n release imports from the package root, after
`server-nest:typecheck` and the engine build pass without it.
