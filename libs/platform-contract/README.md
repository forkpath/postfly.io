# platform-contract

## 用途

版本化 EventEnvelopeV1、smoke payload、exchange/routing 常量和校验；只提供平台事件能力，不虚构产品业务事件。

## Tags、使用者与场景

`type:contract` · `runtime:universal` · `domain:platform`。

Engine 发布者、Pulse/Worker 与其他合法消费者；新增业务事件先定义版本/actor/payload。

依赖同时受 type/runtime/domain 限制，详见[根目录规则](../../docs/architecture/postfly-framework-nx-guide.md#公共入口与运行时)。仅通过已声明 public API 使用，不跨项目相对路径导入源码。

## 环境变量与配置来源

本项目不直接读取环境变量，也不自行加载 .env。配置由宿主通过参数/context 提供；若消费其他库，仍需遵守被调用库的配置契约。

加载时机、dotenv wrapper 和秘密管理见[环境指南](../../docs/development/environment.md)。本表未包含真实凭据。

## 运行与构建

所有命令从仓库根执行：

```sh
pnpm nx show project platform-contract --json
pnpm nx run platform-contract:lint
pnpm nx run platform-contract:typecheck
```

这是库，不启动独立 HTTP/前台进程。通过宿主应用调用 [src/index.ts](src/index.ts) 公共导出；没有标准 build target，源码随消费者构建，不要把 build-deps 当成本库编译产物。

## 单元测试：运行与编写

```sh
pnpm nx run platform-contract:test --run
```

覆盖非法/未知版本、缺 id/correlationId/actor、payload 校验和有效 envelope；不能静默接受未知版本。

现有用例示例：[src/lib/platform-contract.spec.ts](src/lib/platform-contract.spec.ts)。

新增用例放项目 `src` 内，按配置 include 使用 `*.spec.ts`/`*.spec.tsx`；先看 [测试指南](../../docs/development/testing.md) 的环境、mock 与非零用例要求。

## 功能开关

`FEATURE_FLAGS` 是全部功能开关的注册表，每个开关在这里声明默认值。新增开关只改这一处，各端即可用 `FeatureFlagKey` 做类型检查。

- 服务端只保存覆盖值：`public.feature_flag` 表里有某个 key 的行时，以该行的 `enabled` 为准；没有行时用默认值。注册表里没有的 key 不会下发。
- engine 通过 `GET /api/v1/flags` 下发合并后的开关表，匿名可读，结果缓存 15 秒，所以改库后最迟 15 秒生效。
- 客户端用 `@libs/api-client` 的 `flagQueries.all` 拉取，`libs/studio` 提供 `useFeatureFlag(key)`；拉取失败或还没返回时按默认值运行。
- 打开一个开关：`insert into feature_flag (key, enabled, updated_at) values ('extension.video-capture', true, now()) on conflict (key) do update set enabled = excluded.enabled, updated_at = now();`

当前开关：

| key                       | 默认 | 说明                                      |
| ------------------------- | ---- | ----------------------------------------- |
| `extension.video-capture` | 关   | 浏览器插件在特定站点转储视频（M1.3 交付） |
