# 环境配置：谁加载、何时生效

所有命令默认从仓库根运行。.env.example 是配置示例，不是可直接部署的生产值。真实凭据放未跟踪文件或 secret manager，不写入文档/日志。

staging/production 的 GitHub Variables、Secrets、SSH 指纹与服务器 `.env` 配置，见
[GitHub 部署配置清单](github-deployment-setup.md)。

## 加载链

| 场景                                 | 实际来源                                                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| 根 pnpm bootstrap / dev / run doctor | Node 内置解析器读取根 .env，仅展开文件内变量；不继承 shell 数据库配置，拒绝外部数据库自动初始化                            |
| 根 pnpm dev:\*                       | dotenv-cli -e .env 先注入根配置，再启动 Nx                                                                                 |
| 直接 pnpm nx run                     | 继承调用者环境，并受 Nx env 文件加载规则影响；需要确定的环境时用下方显式 wrapper                                           |
| Web / Desktop renderer               | Vite envDir 指向根，公开 `VITE_*` 通常在打包时注入；SSR 启动进程仍需自己的环境                                             |
| Extension                            | wxt.config.ts 按 mode 加载根 env，客户端配置在构建时处理                                                                   |
| Expo                                 | 根 dev wrapper 先注入，Expo 自身也可加载应用目录 env；静态 `EXPO_PUBLIC_*` 引用写进 bundle。EAS 远程构建需单独配置对应环境 |
| Nest                                 | 进程环境 + ConfigModule.forRoot；部分库在 import 时校验，所以启动前就要注入                                                |
| Prisma                               | libs/pg-dao/prisma.config.ts 导入 dotenv，工作目录影响默认文件查找，建议显式 wrapper                                       |
| 容器                                 | Compose environment/env_file 和部署 secrets；重启时改变量不能重写已编译的客户端值                                          |
| 普通库                               | 不拥有独立 .env；读宿主环境或通过参数/DI 注入，见各库 README                                                               |
| 脚本                                 | 一般只读进程 env；部署脚本通过 Compose 的 --env-file 加载 POSTFLY_ENV_FILE（默认 DEPLOY_PATH/.env）                        |

```sh
# .env.local-test 需自行建立，保持未跟踪，只含测试环境值
pnpm exec dotenv -e .env.local-test -- pnpm nx run engine:serve
```

不要通过注入整个 process.env 到客户端来修复缺变量。`VITE_*` / `EXPO_PUBLIC_*` 可被用户读取，只放地址、公开 SDK key、DSN、产品 ID、UI 开关；DB URL、OAuth/支付 secret、签名凭据留在 Node/CI。

本地开发统一访问 Kong，默认地址为 `http://localhost:8080`；bootstrap 遇到端口占用或使用 `--isolated` 时会分配空闲端口，以完成信息和 `.env` 的 `PUBLIC_ORIGIN` 为准。`PUBLIC_ORIGIN`、`VITE_URL`、`VITE_API_BASE_URL` 与 `BETTER_AUTH_URL` 应与公开入口一致；服务自身端口用于网关转发。

## 配置值来源

- 地址/端口：部署拓扑决定，真机 localhost 指手机自身；手机要使用可达的开发机地址。
- DB/Redis/Mongo/RabbitMQ：基础设施管理员或本地 Compose 配置，密码来自 secret manager；示例密码不能投产。
- OAuth：Google/GitHub 应用后台登记 callback 后取得 ID/secret。
- Stripe：测试 Dashboard API key、Price ID；Webhook secret 属于具体 endpoint，不是 API key。
- RevenueCat：移动公开 SDK key 与服务端 REST key、Webhook Authorization secret 各不相同。
- PostHog/GA/Sentry：项目后台提供 key、host、measurement ID、DSN；GA secret 仅 Node，DSN 不是上传/管理 token。
- 观测的环境划分：PostHog 每个环境一个项目（production 用 `postfly`，staging 用 `yambalucy`），同一环境的各端共用并靠 `platform` 属性区分；Sentry 按应用分项目（`postfly-web`、`-desktop`、`-mobile`、`-extension`、`-engine`、`-pulse`、`-worker`），环境靠事件上的 `staging` / `production` 标记区分，本地是 `development`。服务器 `.env` 里 `SENTRY_DSN` 给 engine，`SENTRY_DSN_PULSE`、`SENTRY_DSN_WORKER` 由 compose 映射成对应容器的 `SENTRY_DSN`，留空则该服务不上报。Web 的 `VITE_SENTRY_DSN`、`VITE_POSTHOG_KEY`、`VITE_POSTHOG_HOST` 来自 GitHub 的 `staging` / `production` Environment 变量，部署流程在构建镜像时注入，并把 `VITE_SENTRY_ENVIRONMENT` 设为部署的环境名。移动端 `eas.json` 的 preview 构建标记 `staging`，production 构建标记 `production`。
- 邮件/短信/存储/搜索：厂商后台或最小权限账号提供；域名/签名/模板/bucket/index 事先配置。
- 对象存储：本地由 Compose 里的 MinIO 提供，`STORAGE_END_POINT` 指向它；部署环境用 AWS S3，填 bucket、region 和访问密钥，`STORAGE_END_POINT` 留空。客户端把分片直接 PUT 到预签名地址，所以 bucket 的 CORS 要允许 Web 源的 `PUT` 并暴露 `ETag`；预签名地址的主机与 `STORAGE_END_POINT` 不同时填 `STORAGE_PUBLIC_END_POINT`。浏览器插件的源每个浏览器、每次安装都可能不同，不写进 bucket 的 CORS：正式构建时把预签名地址所在的源填到 `VITE_STORAGE_URL`（如 `https://<bucket>.s3.<region>.amazonaws.com`，发版工作流读取同名的仓库变量），插件据此申请这个源的访问权限后直接 PUT；开发构建和对象存储与 API 同源的环境不用填。
- 搜索：本地与部署的 Compose 都自带单节点 Elasticsearch（只在内部网络可见，无鉴权）。应用设置了 `ELASTICSEARCH_HOST` 才启用搜索索引：engine 查询、worker 写入，索引名为 `ELASTICSEARCH_DATA_INDEX`（默认 `postfly`）加 `-assets-v1`。部署时 `docker-compose.app.yml` 默认把它指向同机的 `elasticsearch` 容器，服务器 `.env` 不需要新增变量；要换成外部集群，在 `.env` 里填 `ELASTICSEARCH_HOST`、`ELASTICSEARCH_PORT`、`ELASTICSEARCH_API_KEY`。内存用 `ELASTICSEARCH_JAVA_OPTS`（默认堆 512 MB）和 `ELASTICSEARCH_MEMORY_LIMIT`（默认 1 GB）调整。搜索不可用时接口退回数据库标题匹配，不影响其他功能。MinIO 只出现在开发 Compose，不进入部署用的 Compose。
- 功能开关：不走环境变量。默认值在 `@libs/platform-contract` 的 `FEATURE_FLAGS`，覆盖值在数据库 `feature_flag` 表，客户端启动时从 `GET /api/v1/flags` 拉取，见该库 README。
- 功能选项：例如 ORGANIZATION_BILLING_ENABLED 仅在业务启用组织计费时开启，与数据库初始化无关。

各 README 列出自身配置和必要的依赖配置链接。新增 env 同步文档与缓存输入；schema 校验仍由代码负责。不要假定 .env.example 已列出每个可选功能变量。

## 已知限制

billing Native 和部分共享库仍使用动态 process.env[key]，不能认为已经通过全仓库 Expo 内联验证；Node mock 测试也不证明真机配置正确，见 [边界说明](boundary-checks.md)。

POSGTRES_DATABASE_URL 是兼容拼写，仅在新变量缺失时回退；新配置使用 POSTGRES_DATABASE_URL。当前读取库只在非 production 打印废弃告警。
