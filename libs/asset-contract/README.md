# asset-contract

## 用途

资产、资产版本、项目、标签、后台任务的 Zod 模式与 DTO；上传管道的分片规划、对象存储键布局；`asset.created`、`job.updated` 事件负载与实时频道命名。

## Tags、使用者与场景

`type:contract` · `runtime:universal` · `domain:content`。

Engine 的 assets / projects / jobs 模块、Worker 处理器、Pulse 事件通道、api-client 与各端界面。

依赖同时受 type/runtime/domain 限制，详见[根目录规则](../../docs/architecture/postfly-framework-nx-guide.md#公共入口与运行时)。仅通过已声明 public API 使用，不跨项目相对路径导入源码。

## 环境变量与配置来源

本项目不直接读取环境变量，也不自行加载 .env。配置由宿主通过参数/context 提供。

## 运行与构建

所有命令从仓库根执行：

```sh
pnpm nx show project asset-contract --json
pnpm nx run asset-contract:lint
pnpm nx run asset-contract:typecheck
```

这是库，不启动独立 HTTP/前台进程。通过宿主应用调用 [src/index.ts](src/index.ts) 公共导出；没有标准 build target，源码随消费者构建。

## 单元测试：运行与编写

```sh
pnpm nx run asset-contract:test --run
```

覆盖资产与归属字段、MIME 到资产类型的映射、列表分页边界、任务状态流转、分片规划与范围、文件名清洗、存储键越界、事件负载。用例标题带 `@m0`。

现有用例：[src/lib/asset-contract.spec.ts](src/lib/asset-contract.spec.ts)。新增用例放项目 `src` 内，使用 `*.spec.ts`；先看[测试指南](../../docs/development/testing.md)。
