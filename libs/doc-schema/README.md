# doc-schema

## 用途

富文本文档的节点与标记类型清单及模式版本。Web 编辑器、移动端 WebView 与服务端转换必须使用同一份清单，否则 Yjs 与 JSON 互转会丢节点。M0 只固定名称与版本，Tiptap 扩展在 M1.2 加入。

## Tags、使用者与场景

`type:contract` · `runtime:universal` · `domain:content`。

M1.2 起的 editor-web、server-collab、Worker 的导入与索引处理器。

依赖同时受 type/runtime/domain 限制，详见[根目录规则](../../docs/architecture/postfly-framework-nx-guide.md#公共入口与运行时)。仅通过已声明 public API 使用，不跨项目相对路径导入源码。

## 环境变量与配置来源

本项目不直接读取环境变量，也不自行加载 .env。配置由宿主通过参数/context 提供。

## 运行与构建

所有命令从仓库根执行：

```sh
pnpm nx show project doc-schema --json
pnpm nx run doc-schema:lint
pnpm nx run doc-schema:typecheck
```

这是库，不启动独立 HTTP/前台进程。通过宿主应用调用 [src/index.ts](src/index.ts) 公共导出；没有标准 build target，源码随消费者构建。

## 单元测试：运行与编写

```sh
pnpm nx run doc-schema:test --run
```

覆盖模式版本、清单无重复、已知与未知类型的判定。

现有用例：[src/lib/doc-schema.spec.ts](src/lib/doc-schema.spec.ts)。新增用例放项目 `src` 内，使用 `*.spec.ts`；先看[测试指南](../../docs/development/testing.md)。
