# server-collab

实时协作的服务端部分：协作令牌的签发与校验，以及（随后加入的）Hocuspocus 实例、鉴权钩子和正文存取。

- engine 用 `createCollabTokenCodec` 给有权限的人签发短效令牌。
- pulse 在 `/collab` 上用同一个编解码器校验令牌，再决定连接是可写还是只读。

令牌的密钥由服务端已有的会话密钥派生，不需要新增环境变量。
