# 项目现状

本页只记录当前可用的能力、已知限制和对应的验收方式，供新成员快速判断。2026-09 至 2026-10 的
实施、失败与修复过程保留在 [归档](archive/) 中，不再更新。

## 已就绪

| 能力          | 状态与入口                                                                                                                                                                  |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 本地启动      | `pnpm bootstrap --seed --start` 一条命令完成配置、安装、基础设施、迁移、演示数据与四个应用；`pnpm run doctor` 诊断。见 [本地启动](bootstrap.md)                             |
| 质量门禁      | 全仓 `nx format:check`、零 warning lint、typecheck、带覆盖率门槛的单测；CI 按 affected 选择并强制执行。见 [CI 检查](testing-ci.md)                                          |
| 分层约束      | Engine/Pulse 的 Domain 与 Application 层禁止导入数据库、SDK 和 infrastructure，由 ESLint 拦截。见 [框架指南](../architecture/postfly-framework-nx-guide.md)                 |
| 业务资源生成  | `nx g @postfly/plugin:resource` 生成 Prisma 到 API client 的全部后端分层与测试。见 [生成器](../../tools/postfly-plugin/README.md)                                           |
| 后端集成测试  | Testcontainers 启动真实 PG/Redis/Mongo/RabbitMQ，失败与中断也会清理。见 [后端测试](testing-backend.md)                                                                      |
| 分支与发布    | dev 与 main 只能经 PR 修改；dev 推送跑受影响套件后部署 staging；dev → main 的发布 PR 与 main 推送各跑一次全量矩阵，通过后部署 production。见 [分支维护](branch-workflow.md) |
| 自托管 Runner | Mobile 与 Desktop 客户端测试可通过仓库变量切到自有 Mac/Windows，默认仍用托管 runner。见 [自托管 Runner](self-hosted-runners.md)                                             |
| 依赖安全      | 官方 registry 审计；本地补丁必须有期限和回归测试；`pnpm ci:patches` 报告补丁的上游新版本。见 [依赖治理](dependency-governance.md)                                           |

## 产品能力（M0 地基）

逐条验收结果见 [M0 验收清单](../plan/acceptance/M0.md)。

| 能力           | 状态与入口                                                                                                                                                                                     |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 资产上传       | 分片直传对象存储、断点续传；接口在 `/api/v1/organizations/:organizationId/{uploads,assets,jobs,projects,tags}`，客户端封装为 `@libs/api-client` 的 `uploadAsset` 与 `useUploadQueue`           |
| 后台任务       | worker 七类队列与 scheduler；上传完成后抽取媒体元数据，`job.updated` 经 pulse 推送                                                                                                             |
| 产品壳         | Web / Desktop 共用 `libs/studio/src/modules/product`（侧栏、空状态、Library）；移动端五个标签页在 `apps/mobile/src/modules/product`；插件弹窗显示登录态、归档选择与「最近收集」（见下方 M1.3） |
| 功能开关       | 注册表在 `@libs/platform-contract`，覆盖值在 `feature_flag` 表，`GET /api/v1/flags` 下发                                                                                                       |
| 请求追踪       | Kong 为每个请求生成 `X-Request-Id`，engine 写入日志与事件 `correlationId`，客户端报错带 `requestId`                                                                                            |
| 本地对象与搜索 | 开发 Compose 内置 MinIO 与 Elasticsearch，`pnpm bootstrap` 一并启动；部署 Compose 也带 Elasticsearch                                                                                           |

## 产品能力（M1）

| 阶段            | 状态与入口                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1.1 资产库     | 已完成，见 [M1.1 验收清单](../plan/acceptance/M1.1.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| M1.2 文档协作   | 已完成：多人实时编辑、离线可写、版本与回滚、评论、导入 Markdown / TXT / HTML；20 连接压测待 staging 复测。见 [M1.2 验收清单](../plan/acceptance/M1.2.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| M1.3 浏览器插件 | 进行中：插件登录已完成（插件自己的会话，网页上批准，可在安全设置里撤销，见决策 D-033）；右键存图已能在页面内取原图并入库，未登录或断网时先存本机、之后自动补传（D-034），页面里读不到的网络图片由服务端代为下载入库，只访问公网地址（D-035）；网页剪藏已完成，整页或选中内容存为文档，图片入库并嵌入，原始快照可下载（D-036）；弹窗已完成，可选项目与标签并记住，列出库里最新 10 条（D-037）；视频转储的服务端已完成：四个站点各有开关、默认全关，识别规则由服务端下发、可不发版修改，worker 用 yt-dlp 下载入库（D-038）；插件端也已完成：四个站点是可选权限，用户在弹窗里逐站允许，视频页横幅带授权提示（D-039）；真实站点待法务确认后走查。Chrome、Edge、Firefox 三个包已能构建并自动核对清单，包里只有弹窗和后台脚本（D-040）。剩下 M1 结束时的真实浏览器走查。见 [M1.3 验收清单](../plan/acceptance/M1.3.md) |

各阶段的决定与取舍记在 [决策记录](../plan/decisions.md)。

## 已知限制

- **产品能力待验收**：Desktop 打包产物的上传、iPhone 与 Android 真机的相册上传尚未验证；Library 暂无缩略图，
  处理中的资产靠轮询刷新；Sentry 与 PostHog 需填入各端密钥后在 staging 验证。
- **部署**：staging 的 Kong 网关、公网 HTTPS 和 production 部署尚未完成验收。步骤见
  [GitHub 部署配置](github-deployment-setup.md)。
- **安全补丁期限**：`.github/security-mitigations.json` 中的补丁豁免到期后，审计会按未修复处理并阻断 CI。
  到期前需升级上游版本或重新评审，可用 `pnpm ci:patches` 查看上游是否已有新版本。
- **启动平台**：Intel macOS 有完整计时验收；Linux 由 CI 的 `bootstrap` 任务在启动相关文件变更及全量运行时验收；
  Apple Silicon macOS 与 Windows 尚未验收。
- **生成器不生成 UI**：资源生成器只生成后端和 API client。页面需手写，可参考
  `libs/studio/src/modules/admin` 的列表（`useDataTable`）与表单，以及 `apps/web/src/routes/_app/admin` 的路由。
- **专项验收**：macOS 签名升级、真机硬件、商店发布、真实第三方账户与 Firefox 扩展加载需在使用这些能力的项目中单独验收。

## 如何复核

```sh
pnpm run doctor
pnpm nx run-many -t lint,typecheck,test --all
pnpm ci:checks
pnpm ci:patches
```

后端真实集成测试需要 Docker：`pnpm nx run-many -t test-integration,e2e -p engine,pulse,worker`。
本地通过不能替代远端 CI；CI 结果以对应提交的 `Required checks` 为准。
