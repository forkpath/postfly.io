# server-collab

实时协作的服务端部分：协作令牌的签发与校验，以及基于 Hocuspocus 的协作服务器（鉴权、只读、正文存取、多实例同步）。

- engine 用 `createCollabTokenCodec` 给有权限的人签发 5 分钟有效的令牌。
- pulse 用 `createCollabServer` 得到协作服务器，把 `/collab` 上的 WebSocket 连接交给它；正文的读写通过 `CollabContentStore` 接口由宿主提供。
- 一个令牌只能打开签发时对应的那一篇文档；只读角色的写入被丢弃；令牌到期前服务端会向客户端索取新令牌，到期未换新的连接被断开（`sweepCollabTokens`）。

令牌的密钥由服务端已有的会话密钥派生，不需要新增环境变量。做法与取舍见决策记录 D-024、D-026。

## 测试

```sh
pnpm nx run server-collab:test --run
```

`src/lib/collab-server.spec.ts` 启动真实的协作服务器并用真实的客户端连接，不依赖数据库和 Redis；多实例与存储的验证在 `services/pulse/tests/collab.e2e.spec.ts`。
