# workflow-contract

## 用途

工作流定义版本、节点种类、触发器类型与运行状态的词表。M0 只固定其他契约会引用的词汇，工作流 JSON 定义的 Zod 模式与节点注册表在 M3.1 加入。

## Tags、使用者与场景

`type:contract` · `runtime:universal` · `domain:content`。

M3.1 起的 flow-web、server-workflow、Engine 的 workflows 模块。

依赖同时受 type/runtime/domain 限制，详见[根目录规则](../../docs/architecture/postfly-framework-nx-guide.md#公共入口与运行时)。仅通过已声明 public API 使用，不跨项目相对路径导入源码。

## 环境变量与配置来源

本项目不直接读取环境变量，也不自行加载 .env。配置由宿主通过参数/context 提供。

## 运行与构建

所有命令从仓库根执行：

```sh
pnpm nx show project workflow-contract --json
pnpm nx run workflow-contract:lint
pnpm nx run workflow-contract:typecheck
```

这是库，不启动独立 HTTP/前台进程。通过宿主应用调用 [src/index.ts](src/index.ts) 公共导出；没有标准 build target，源码随消费者构建。

## 单元测试：运行与编写

```sh
pnpm nx run workflow-contract:test --run
```

覆盖定义版本、词表无重复、触发器类型判定。

现有用例：[src/lib/workflow-contract.spec.ts](src/lib/workflow-contract.spec.ts)。新增用例放项目 `src` 内，使用 `*.spec.ts`；先看[测试指南](../../docs/development/testing.md)。
