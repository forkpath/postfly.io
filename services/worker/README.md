# worker

## 用途

Nest 后台 RabbitMQ 消费应用，提供版本化 handler registry、PG Inbox 幂等、重试/DLQ 与健康端点。`platform.smoke` 是用于演示和验证消息链路的处理器；新增业务在 registry 中显式注册。

### 任务队列

业务任务按七类队列消费：`jobs.media`、`jobs.ai`、`jobs.flow`、`jobs.ingest`、`jobs.publish`、`jobs.index`、`jobs.notify`，每类一个死信队列 `jobs.<类>.dlq`。名称和「哪些事件触发哪类队列」定义在 `@libs/asset-contract`（`jobQueueName`、`JOB_QUEUE_TRIGGERS`）。

- 一条消息对应一个 `job` 行。`JobRunner` 把任务置为 running，执行处理器，再置为 succeeded；失败且还有重试机会时回到 queued，用尽后为 failed。每次状态变化都向 pulse 监听的 Redis 频道发布 `job.updated`。
- 处理器抛 `PermanentJobError` 表示重试也没用（文件不是媒体、资产已删除），任务直接 failed，消息正常确认，不进死信队列。其他错误按 5 秒起的指数退避重试，最多 5 次。
- 重试共用一组延迟队列 `jobs.retry.<毫秒>`：重试消息发到 `platform.jobs.retry.v1`，路由键为 `<毫秒>.<队列名>`，到期后带着原路由键回到事件交换机，再进入原队列。
- scheduler 每 30 秒扫描停在 queued 超过 60 秒的任务并重新投递（engine 先写任务行再发消息，两步之间崩溃会留下没人处理的任务）。重投消息的 id 仍是任务 id，原消息如果其实已处理，Inbox 会忽略这条。
- `media.extract-metadata` 用 ffprobe 读取尺寸和时长。ffprobe 只允许打开白名单内的容器格式，播放列表类格式（HLS、DASH、concat）被排除，避免用户上传的文件让它去访问别的地址。
- `ingest.image` 替人把网页上的一张图片下载进资产库（浏览器插件在页面里读不到的图片）。下载只经过 `public-fetch.ts`：只连公网地址（建立连接时检查，跳转逐次检查），30 秒、20 MB、只收图片，不带任何凭据；规则没有环境变量可以放宽。成功后建资产并排 `media.extract-metadata`。worker 所在的机器需要能访问外网。决策见 `docs/plan/decisions.md` D-035。
- `ingest.web` 把插件剪藏的网页变成文档。插件把页面快照当作普通 HTML 文件上传（来源 `extension`）；入库任务完成后为这类资产排 `ingest.web`：用 Readability 取正文（选中内容原样保留），页面里的图片经 `public-fetch.ts` 下载成资产并嵌入，文本写入 Mongo，资产变成文档，再发 `doc.changed` 让索引任务算字数。页面里的东西不执行、不加载。失败时资产保持为上传的 HTML 文件。决策见 `docs/plan/decisions.md` D-036。
- `media.make-preview` 在入库任务成功后由 worker 自己排队（每个资产只排一次）：视频转成不超过 720p 的 H.264 MP4，浏览器播不了的音频转成 AAC，存为资产的 `preview` 版本。转码写到临时目录再上传，结束后删除；时限为片长的 4 倍，最少 10 分钟、最多 3 小时。失败不影响资产本身。决策见 `docs/plan/decisions.md` D-016。

## Tags、使用者与场景

`type:app` · `runtime:node` · `domain:composition`。

由 Engine/平台发布者经 RabbitMQ 提交信封；业务请求通过 Engine 或 Pulse 进入，Worker 不提供公网业务 API。

依赖同时受 type/runtime/domain 限制，详见[根目录规则](../../docs/architecture/postfly-framework-nx-guide.md#公共入口与运行时)。仅通过已声明 public API 使用，不跨项目相对路径导入源码。

## 环境变量与配置来源

dev:worker 从根 .env 注入；app.module 组装 mongo/rabbitmq；main 读 WORKER_PORT（默认 3002）。平台队列与 handler 由代码契约决定，修改时同步生产者与消费者。

| 变量                                                                                                              | 含义                                                           | 何时配置/默认                            | 值从哪里来                                                   |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------ |
| `POSTGRES_DATABASE_URL`                                                                                           | Prisma/pg 连接串（含主机、库名与认证）                         | 连接 PG 时必填                           | 管理员提供或由本地 POSTGRES_HOST/PORT/USER/PASSWORD/DB 组合  |
| `POSGTRES_DATABASE_URL`                                                                                           | 旧拼写，只有新变量未设时回退                                   | 仅兼容；不要新增依赖                     | 旧部署配置；非生产会告警                                     |
| `NODE_ENV`                                                                                                        | 运行模式 development/test/production                           | 默认 development                         | 运行命令/部署环境                                            |
| `MONGO_HOST` / `MONGO_PORT`                                                                                       | Mongo 连接地址与端口                                           | 连接时配置；本地默认 localhost/27017     | Mongo/Compose                                                |
| `MONGO_INITDB_ROOT_USERNAME` / `MONGO_INITDB_ROOT_PASSWORD` / `MONGO_INITDB_DATABASE`                             | Mongo 用户/密码/库名                                           | 连接时配置；源码示例凭据不能投产         | Mongo 管理员；实际服务应使用最小权限账号                     |
| `RABBITMQ_URI`                                                                                                    | AMQP 连接串                                                    | 队列连接需要；默认 amqp://localhost:5672 | RabbitMQ vhost/服务账户/网络地址                             |
| `RABBITMQ_EXCHANGE_NAME` / `RABBITMQ_EXCHANGE_TYPE`                                                               | 业务 exchange 名与 direct/topic/fanout 类型                    | 默认 core/direct                         | 消费/发布双方约定；平台 smoke 使用契约内固定 exchange        |
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD`                                                                    | 发布 `job.updated` 用的 Redis                                  | 默认 localhost/6379                      | 与 pulse 使用同一个 Redis                                    |
| `STORAGE_ACCESS_KEY_ID` / `STORAGE_ACCESS_KEY_SECRET` / `STORAGE_BUCKET` / `STORAGE_REGION` / `STORAGE_END_POINT` | 读取资产原件的对象存储                                         | 处理媒体任务时必填                       | 部署用 AWS S3；本地由 bootstrap 指向 MinIO                   |
| `WORKER_QUEUES`                                                                                                   | 本进程消费的队列类别                                           | 默认 all；可填 none 或逗号分隔的类别     | 按部署拆分进程时配置                                         |
| `WORKER_SCHEDULER`                                                                                                | 是否运行补投递扫描                                             | 默认 true                                | 只做消费的进程设为 false                                     |
| `WORKER_SCHEDULER_INTERVAL_MS` / `WORKER_SCHEDULER_STALE_MS`                                                      | 扫描间隔与「排队多久算滞留」                                   | 默认 30000 / 60000                       | 一般不需要改                                                 |
| `WORKER_TRASH_PURGE_INTERVAL_MS`                                                                                  | 回收站清理的扫描间隔（清除移入回收站超过 30 天的资产及其文件） | 默认 3600000                             | 一般不需要改；`WORKER_SCHEDULER=false` 的进程不清理          |
| `ELASTICSEARCH_HOST` / `ELASTICSEARCH_PORT`                                                                       | 搜索索引的地址；不设置则不写索引                               | 部署 Compose 指向同机的 `elasticsearch`  | 索引是数据库的副本，丢失后自动重建                           |
| `WORKER_SEARCH_INDEX_INTERVAL_MS` / `WORKER_SEARCH_FULL_SYNC_INTERVAL_MS`                                         | 搜索索引跟随资产变化的轮询间隔与全量同步间隔                   | 默认 3000 / 86400000                     | 一般不需要改；`WORKER_SCHEDULER=false` 的进程不写索引        |
| `FFPROBE_PATH`                                                                                                    | ffprobe 可执行文件路径                                         | 默认从 PATH 查找                         | 镜像内置；本机开发需安装 FFmpeg                              |
| `YT_DLP_PATH`                                                                                                     | yt-dlp 可执行文件路径（`ingest.video` 下载视频用）             | 默认从 PATH 查找                         | 镜像内置固定版本；视频转储默认关闭，本机不装也不影响其他任务 |
| `PUSH_PROVIDER`                                                                                                   | 任务完成后是否给手机发推送：`expo` 表示经 Expo 推送服务发送    | 默认不发，只写站内通知                   | 手机端配好 APNs/FCM 凭据后再设为 expo                        |
| `EXPO_ACCESS_TOKEN`                                                                                               | Expo 推送服务的访问令牌                                        | 可选                                     | 仅当 Expo 项目开启了「发送推送需要令牌」                     |
| `WORKER_CONCURRENCY`                                                                                              | prefetchCount 并发控制输入                                     | 默认/校验见 rabbitmq.module.ts           | 依据 Worker 容量配置，不等于 Nx parallel                     |

加载时机、dotenv wrapper 和秘密管理见[环境指南](../../docs/development/environment.md)。本表未包含真实凭据。

## 运行与构建

所有命令从仓库根执行：

```sh
pnpm nx show project worker --json
pnpm dev:worker
pnpm nx run worker:build
pnpm nx run worker:lint
pnpm nx run worker:typecheck
```

## 单元测试：运行与编写

```sh
pnpm nx run worker:test --run
```

参考 platform-event.consumer.spec.ts 和 registry spec；mock Inbox/Amqp/handler，覆盖幂等、重试次数、DLQ、未知版本，注入随机源验证退避，不实际 sleep。

现有用例示例：[src/app/platform-event.consumer.spec.ts](src/app/platform-event.consumer.spec.ts)、[src/app/platform-handler.registry.spec.ts](src/app/platform-handler.registry.spec.ts)。

新增用例放项目 `src` 内，按配置 include 使用 `*.spec.ts`/`*.spec.tsx`；先看 [测试指南](../../docs/development/testing.md) 的环境、mock 与非零用例要求。

## 集成与 E2E：运行与编写

```sh
pnpm nx run worker:test-integration
pnpm nx run worker:e2e
```

真实 RabbitMQ/PG 套件验证 Inbox 完成、重复投递、长租约不阻塞短 TTL 重试、最后一次失败与 DLQ、活动租约重投，以及杀进程后重启恢复；集成套件覆盖并发认领、租约恢复与旧处理者的写入限制。外部业务副作用仍需幂等键和自己的业务用例。

需要可运行 Linux 容器的 Docker / Compose v2。入口自动创建本机隔离环境、迁移和测试数据，完成后保存日志并清理；不会读取开发 `.env` 或连接外部数据库。用例放在 `tests/*.integration.spec.ts` / `tests/*.e2e.spec.ts`，不能直接运行内部 runner 指向开发库。

报告位于 `dist/test-results/worker/<suite>/<run-id>/`。fixture、失败清理和新增用例说明见 [后端测试指南](../../docs/development/testing-backend.md)，实际结果见 [项目现状](../../docs/development/status.md)。
