# channel-contract

## 用途

平台词表与第一批分发平台的发布方式（X 走官方接口，小红书走发布包加手机唤起）。渠道账号、追踪源、动态条目、发布记录的模式在 M3.2、M3.3 加入。

## Tags、使用者与场景

`type:contract` · `runtime:universal` · `domain:content`。

M3.2 起的 server-channels、Engine 的 channels / publications / sources 模块、Publish 与 Radar 页面。

依赖同时受 type/runtime/domain 限制，详见[根目录规则](../../docs/architecture/postfly-framework-nx-guide.md#公共入口与运行时)。仅通过已声明 public API 使用，不跨项目相对路径导入源码。

## 环境变量与配置来源

本项目不直接读取环境变量，也不自行加载 .env。配置由宿主通过参数/context 提供。

## 运行与构建

所有命令从仓库根执行：

```sh
pnpm nx show project channel-contract --json
pnpm nx run channel-contract:lint
pnpm nx run channel-contract:typecheck
```

这是库，不启动独立 HTTP/前台进程。通过宿主应用调用 [src/index.ts](src/index.ts) 公共导出；没有标准 build target，源码随消费者构建。

## 单元测试：运行与编写

```sh
pnpm nx run channel-contract:test --run
```

覆盖平台词表无重复、首批平台的发布方式、平台判定。

现有用例：[src/lib/channel-contract.spec.ts](src/lib/channel-contract.spec.ts)。新增用例放项目 `src` 内，使用 `*.spec.ts`；先看[测试指南](../../docs/development/testing.md)。
