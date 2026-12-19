# extension

## 用途

WXT 浏览器扩展，包含 popup（登录、选择归档的项目与标签、最近收集、视频站点授权）与 background（登录、右键存图、网页剪藏、视频页横幅），使用自己的会话、API 和监控。

视频转储默认关闭：站点由服务端的开关和规则决定（`GET /api/v1/video-sites`），四个站点的域名只是 `optional_host_permissions`，服务端打开某个站点后用户在弹窗里逐站允许，视频页上才有「保存视频」横幅（决策 D-038、D-039）。

## Tags、使用者与场景

`type:app` · `runtime:web` · `domain:composition`。

Chrome、Edge、Firefox 用户；通过浏览器加载扩展产物，不能由其他库导入此 app。

依赖同时受 type/runtime/domain 限制，详见[根目录规则](../../docs/architecture/postfly-framework-nx-guide.md#公共入口与运行时)。仅通过已声明 public API 使用，不跨项目相对路径导入源码。

## 环境变量与配置来源

`src/lib/env.ts` 读取 VITE_URL（站点地址）、VITE_API_BASE_URL（Engine）、VITE_DEFAULT_LOCALE/VITE_THEME_MODE（UI 设置），均由根 .env/部署构建提供；wxt.config.ts 根据 MODE/NODE_ENV 加载根 env。监控使用 VITE_SENTRY_EXTENSION_DSN 与 VITE_SENTRY_ENVIRONMENT（Sentry 后台/环境名），埋点用 VITE_POSTHOG_KEY/HOST。公开配置不要放 token/secret。

| 变量                                     | 含义                            | 何时配置/默认                                                          | 值从哪里来                                    |
| ---------------------------------------- | ------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------- |
| `API_BASE_URL`                           | SSR 默认 API 地址               | 默认 http://localhost:8000                                             | SSR 可达的 Engine 地址；显式 baseURL 参数优先 |
| `VITE_API_BASE_URL`                      | Desktop/Extension 默认 API 地址 | 默认 http://localhost:8000                                             | 客户端可达 Engine 地址；显式 baseURL 参数优先 |
| `EXPO_PUBLIC_API_BASE_URL`               | Mobile 默认 API 地址            | 默认 http://localhost:8000                                             | 手机可达 Engine 地址；推荐宿主静态读取后传参  |
| `VITE_ANALYTICS_PROVIDER`                | 分析 provider 选择              | 默认 posthog；schema 也接受 google-analytics，是否有实现需看 providers | 开发者选择；native 不应据 enum 推断有 GA 实现 |
| `VITE_POSTHOG_KEY` / `VITE_POSTHOG_HOST` | PostHog 项目 key/接收端点       | 启用 PostHog 时填写 key；host 默认 https://us.i.posthog.com            | PostHog 项目设置                              |
| `VITE_GOOGLE_ANALYTICS_MEASUREMENT_ID`   | GA4 Measurement ID              | 启用 GA 时配置                                                         | GA4 数据流设置                                |

依赖配置：[auth-client-web](../../libs/auth-client-web/README.md)、[monitoring-web](../../libs/monitoring-web/README.md)。只在实际启用对应路径时提供厂商配置，不把服务端密钥放到客户端。

读取/配置定义：[src/lib/env.ts](src/lib/env.ts)。

加载时机、dotenv wrapper 和秘密管理见[环境指南](../../docs/development/environment.md)。本表未包含真实凭据。

## 运行与构建

所有命令从仓库根执行：

```sh
pnpm nx show project extension --json
pnpm dev:extension
pnpm nx run extension:build
pnpm nx run extension:lint
pnpm nx run extension:typecheck
```

`pnpm nx run extension:dev-firefox` 开发 Firefox；`pnpm nx run extension:build` 聚合 Chrome、Edge、Firefox 三个包（都是 Manifest V3，只含弹窗和后台脚本），产物目录 build/.output；`pnpm nx run extension:check-packages` 核对三个包的清单（见 GUIDE.md「检查三个包」）；不要将生成 ZIP 当作商店已发布。

## 单元测试：运行与编写

```sh
pnpm nx run extension:test
pnpm nx run extension:typecheck-tests
```

使用 Vitest、jsdom 与 WXT 官方 fake browser。用例放在 `tests/**/*.spec.ts` / `*.spec.tsx`，覆盖消息、存储竞争和错误边界，不读取开发者 `.env`。报告在 `dist/test-results/extension/unit`；browser API mock 不证明真实扩展权限与进程通信。

## E2E：运行与编写

```sh
pnpm exec playwright install chromium
pnpm nx run extension:e2e
```

自动构建独立测试产物并加载到真实 Chromium，验证包里只有弹窗和后台脚本、storage、重载、插件登录、右键存图、网页剪藏、弹窗（归档选择、最近收集）和视频横幅（站点规则由用例写进 `server.videoSites`）。新用例放在 `e2e/`，复用 `fixtures.ts` 的独立 profile 与失败诊断。后台脚本发出的请求 Playwright 拦不到，需要接口的用例用 `e2e/stub-server.ts`（监听测试构建写死的 `127.0.0.1:4178`，同时充当接口、对象存储、登录确认页和一个带图片的网页；项目、标签和资产列表由用例写进 `server.projects`、`server.tags`、`server.assets`）；这个端口只有一个，所以用例文件串行执行。浏览器自带的右键菜单无法自动点击，用例把点击事件直接交给真实的后台脚本。

`extension:smoke` 保留生产配置构建验证；`extension:e2e-artifact` 验证已解压的发布 ZIP；两者只跑不依赖接口地址的 `e2e/framework.spec.ts`（登录与存图用例需要按测试地址编译的产物），详见 [测试指南](../../docs/development/testing.md#extension-真实浏览器测试)。Edge 的包在 `extension:check-packages` 里加载进 Chromium 运行（Edge 用同一个内核，但不是真正的 Edge）。Firefox 只有构建与清单核对，没有自动化的真实运行；Edge 和 Firefox 的真实运行在走查里做（M1.3-A9）。
