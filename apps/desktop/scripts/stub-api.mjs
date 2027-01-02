import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

import { Hocuspocus } from '@hocuspocus/server'
import { WebSocketServer } from 'ws'

// 桌面端端到端测试用的服务端替身：只实现登录、Home、Library、上传和文档协作用到的接口。
// 它按真实服务端的规矩检查请求：登录要求 Origin 是服务端自己的 origin，业务接口要求会话 cookie，
// 存储地址只对服务端的 origin 放行 CORS。这样测到的是桌面端主进程的转发、cookie 和跨源处理。
const SESSION_COOKIE = 'postfly.session_token'
const ORGANIZATION_ID = 'org_desktop_e2e'
const USER = {
  id: 'user_desktop_e2e',
  name: 'Desktop Tester',
  email: 'desktop@example.test',
  emailVerified: true,
  image: null,
  role: 'user',
  banned: false,
  twoFactorEnabled: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z'
}
const ORGANIZATION = {
  id: ORGANIZATION_ID,
  name: 'Desktop workspace',
  slug: 'desktop-workspace',
  logo: null,
  metadata: null,
  createdAt: '2026-12-01T00:00:00.000Z'
}
const DOC_MIME = 'application/vnd.postfly.doc'
const COLLAB_TOKEN = 'stub-collab-token'
const documentNameOf = id => `doc:${ORGANIZATION_ID}:${id}`
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

function asset(base, overrides) {
  return {
    id: randomUUID(),
    type: 'image',
    title: 'Untitled',
    projectId: null,
    source: 'upload',
    sourceUrl: null,
    sourceTitle: null,
    status: 'ready',
    mime: 'image/png',
    sizeBytes: 2048,
    durationMs: null,
    width: 640,
    height: 480,
    tagIds: [],
    duplicateOfId: null,
    thumbnailUrl: `${base}/storage/thumbnail.png`,
    deletedAt: null,
    createdBy: USER.id,
    createdAt: '2026-12-10T08:00:00.000Z',
    updatedAt: '2026-12-10T08:00:00.000Z',
    ...overrides
  }
}

async function readBody(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  return Buffer.concat(chunks)
}

export async function startStubApi(port = 0) {
  const state = {
    offline: false,
    signedIn: false,
    activeOrganizationId: null,
    assets: [],
    uploads: new Map(),
    docs: new Map(),
    /** 网页为桌面端登录发出的一次性代码：代码 -> 那次登录的 state 与 challenge。 */
    desktopCodes: new Map(),
    /** 为 true 时协作服务连不上，其他接口照常。 */
    collabDown: false,
    /** 每个请求一条："METHOD path"。 */
    requests: [],
    /** 测试关心的检查没通过时记在这里，结束前断言为空。 */
    violations: []
  }
  let base = ''

  const json = (response, status, body, headers = {}) => {
    response.writeHead(status, { 'Content-Type': 'application/json', ...headers })
    response.end(JSON.stringify(body))
  }
  const ok = (response, data, status = 200) => json(response, status, { code: 0, msg: 'ok', data })
  const hasSession = request =>
    state.signedIn && (request.headers.cookie ?? '').split(/;\s*/).includes(`${SESSION_COOKIE}=stub-session`)

  const server = createServer((request, response) => {
    void handle(request, response).catch(error => {
      state.violations.push(`handler failed: ${error?.message ?? error}`)
      if (!response.headersSent) response.writeHead(500)
      response.end()
    })
  })

  async function handle(request, response) {
    if (state.offline) {
      request.socket.destroy()
      return
    }
    const url = new URL(request.url, base)
    const route = `${request.method} ${url.pathname}`
    state.requests.push(route)

    // ── 对象存储的替身：与真实存储一样，只对 Web 站点（服务端）的 origin 放行 ──
    if (url.pathname.startsWith('/storage/')) {
      const origin = request.headers.origin
      if (origin && origin !== base) state.violations.push(`storage request from origin ${origin}`)
      const cors =
        origin === base
          ? {
              'Access-Control-Allow-Origin': base,
              'Access-Control-Allow-Methods': 'GET, PUT',
              'Access-Control-Allow-Headers': 'content-type',
              'Access-Control-Expose-Headers': 'ETag'
            }
          : {}
      if (request.method === 'OPTIONS') {
        response.writeHead(204, cors)
        response.end()
        return
      }
      if (request.method === 'PUT') {
        const body = await readBody(request)
        const upload = state.uploads.get(url.pathname.split('/')[3])
        if (upload) upload.received += body.length
        response.writeHead(200, { ...cors, ETag: '"part-1"' })
        response.end()
        return
      }
      response.writeHead(200, { ...cors, 'Content-Type': 'image/png', 'Content-Length': PNG.length })
      response.end(PNG)
      return
    }

    // ── 登录（Better Auth） ──
    if (route === 'GET /api/auth/get-session') {
      if (!hasSession(request)) return json(response, 200, null)
      return json(response, 200, {
        session: {
          id: 'session_desktop_e2e',
          userId: USER.id,
          token: 'stub-session',
          activeOrganizationId: state.activeOrganizationId,
          expiresAt: '2099-01-01T00:00:00.000Z',
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z'
        },
        user: USER
      })
    }
    if (route === 'POST /api/auth/sign-in/email') {
      const body = JSON.parse((await readBody(request)).toString() || '{}')
      // 真实服务端拒绝来源不可信的登录请求；桌面端主进程必须以服务端的 origin 转发。
      if (request.headers.origin !== base) {
        state.violations.push(`sign-in from origin ${request.headers.origin}`)
        return json(response, 403, { message: 'Invalid origin', code: 'INVALID_ORIGIN' })
      }
      if (body.email !== USER.email || body.password !== 'correct-horse-battery')
        return json(response, 401, { message: 'Invalid email or password', code: 'INVALID_EMAIL_OR_PASSWORD' })
      state.signedIn = true
      return json(
        response,
        200,
        { redirect: Boolean(body.callbackURL), url: body.callbackURL, token: 'stub-session', user: USER },
        { 'Set-Cookie': `${SESSION_COOKIE}=stub-session; Path=/; HttpOnly; SameSite=Lax` }
      )
    }
    // 浏览器登录的最后一步：应用用一次性代码换会话。和真实服务端一样，代码只能用一次，
    // 并且要带上发起登录的那个应用才有的密钥（PKCE）。
    if (route === 'POST /api/auth/electron/token') {
      const body = JSON.parse((await readBody(request)).toString() || '{}')
      if (request.headers.origin !== base) {
        state.violations.push(`desktop code exchange from origin ${request.headers.origin}`)
        return json(response, 403, { message: 'Invalid origin', code: 'INVALID_ORIGIN' })
      }
      const issued = state.desktopCodes.get(body.token)
      state.desktopCodes.delete(body.token)
      if (!issued) return json(response, 404, { message: 'Invalid or expired token.', code: 'INVALID_TOKEN' })
      const challenge = createHash('sha256')
        .update(String(body.code_verifier ?? ''))
        .digest('base64url')
      if (issued.state !== body.state || issued.codeChallenge !== challenge)
        return json(response, 400, { message: 'Invalid code verifier', code: 'INVALID_CODE_VERIFIER' })
      state.signedIn = true
      return json(
        response,
        200,
        { token: 'stub-session', user: USER },
        { 'Set-Cookie': `${SESSION_COOKIE}=stub-session; Path=/; HttpOnly; SameSite=Lax` }
      )
    }
    if (url.pathname.startsWith('/api/auth/passkey/')) {
      // 桌面端的登录页不提供通行密钥（窗口内完成不了）；出现这个请求说明入口又回来了。
      state.violations.push(`${route}: the desktop sign-in page must not offer passkeys`)
      return json(response, 404, { message: 'Not available in the stub', code: 'STUB' })
    }
    if (url.pathname.startsWith('/api/auth/organization/')) {
      if (!hasSession(request)) return json(response, 401, { message: 'Unauthorized', code: 'UNAUTHORIZED' })
      if (route === 'GET /api/auth/organization/list') return json(response, 200, [ORGANIZATION])
      if (route === 'POST /api/auth/organization/set-active') {
        state.activeOrganizationId = ORGANIZATION_ID
        return json(response, 200, ORGANIZATION)
      }
      return json(response, 400, { message: 'Not available in the stub', code: 'STUB' })
    }
    if (url.pathname.startsWith('/api/auth/'))
      return json(response, 404, { message: 'Not available in the stub', code: 'STUB' })

    // ── 业务接口：一律要求会话 cookie ──
    if (url.pathname.startsWith('/api/v1/')) {
      if (route === 'GET /api/v1/flags') return ok(response, { flags: {} })
      if (!hasSession(request)) {
        state.violations.push(`${route} without a session cookie`)
        return json(response, 401, { code: 401, msg: 'Unauthorized', data: null })
      }
      const scope = `/api/v1/organizations/${ORGANIZATION_ID}`
      if (!url.pathname.startsWith(`${scope}/`)) return json(response, 404, { code: 404, msg: 'Not found', data: null })
      const rest = url.pathname.slice(scope.length)
      if (request.method === 'GET' && rest === '/assets') {
        const limit = Number(url.searchParams.get('limit') ?? 50)
        return ok(response, { items: state.assets.slice(0, limit), nextCursor: null })
      }
      // 资产详情和原始文件的下载地址（查看器用）。版本 id 要是 UUID：把资产 id 的第一位换掉得到一个固定的。
      const originalVersionId = assetId => (assetId[0] === 'f' ? 'e' : 'f') + assetId.slice(1)
      const detailMatch = /^\/assets\/([^/]+)$/.exec(rest)
      if (request.method === 'GET' && detailMatch) {
        const found = state.assets.find(item => item.id === detailMatch[1])
        if (!found) return json(response, 404, { code: 404, msg: 'Not found', data: null })
        return ok(response, {
          ...found,
          versions: [
            {
              id: originalVersionId(found.id),
              assetId: found.id,
              kind: 'original',
              mime: found.mime,
              sizeBytes: found.sizeBytes,
              params: null,
              createdByJobId: null,
              createdAt: found.createdAt
            }
          ]
        })
      }
      if (request.method === 'GET' && /^\/assets\/[^/]+\/versions\/[^/]+\/download$/.test(rest))
        return ok(response, {
          url: `${base}/storage/thumbnail.png`,
          expiresAt: new Date(Date.now() + 3600_000).toISOString()
        })
      if (request.method === 'GET' && ['/jobs', '/views', '/tags', '/projects'].includes(rest))
        return ok(response, { items: [], nextCursor: null })
      if (request.method === 'GET' && rest === '/usage') {
        const images = state.assets.filter(item => item.type === 'image')
        const bytes = images.reduce((sum, item) => sum + item.sizeBytes, 0)
        return ok(response, {
          assetCount: state.assets.length,
          trashedCount: 0,
          storageBytes: bytes,
          byType: ['image', 'video', 'audio', 'doc'].map(type => ({
            type,
            count: type === 'image' ? images.length : 0,
            bytes: type === 'image' ? bytes : 0
          }))
        })
      }
      // ── 文档：新建、读取、协作令牌（正文不经过这些接口，走 /collab）──
      if (request.method === 'POST' && rest === '/docs') {
        const now = new Date().toISOString()
        const created = asset(base, {
          type: 'doc',
          title: 'Untitled',
          mime: DOC_MIME,
          sizeBytes: 0,
          width: null,
          height: null,
          thumbnailUrl: null,
          createdAt: now,
          updatedAt: now
        })
        const doc = {
          id: created.id,
          title: created.title,
          projectId: null,
          workspaceRole: 'editor',
          role: 'owner',
          wordCount: 0,
          contentUpdatedAt: null,
          deletedAt: null,
          members: [{ userId: USER.id, name: USER.name, email: USER.email, image: null, role: 'owner' }],
          createdAt: now,
          updatedAt: now
        }
        state.assets.unshift(created)
        state.docs.set(doc.id, doc)
        return ok(response, doc, 201)
      }
      const docMatch = /^\/docs\/([^/]+)(\/collab-token)?$/.exec(rest)
      const doc = docMatch ? state.docs.get(docMatch[1]) : undefined
      if (docMatch && !doc) return json(response, 404, { code: 404, msg: 'Not found', data: null })
      if (request.method === 'GET' && doc && !docMatch[2]) return ok(response, doc)
      if (request.method === 'POST' && doc && docMatch[2])
        return ok(response, {
          token: COLLAB_TOKEN,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
          documentName: documentNameOf(doc.id),
          role: 'owner',
          user: { id: USER.id, name: USER.name, image: null, color: '#5B7F3A' }
        })
      if (request.method === 'POST' && rest === '/uploads') {
        const body = JSON.parse((await readBody(request)).toString())
        const upload = {
          uploadId: randomUUID(),
          assetId: randomUUID(),
          title: body.title ?? String(body.filename).replace(/\.[^.]+$/, ''),
          mime: body.mime,
          sizeBytes: body.sizeBytes,
          received: 0
        }
        state.uploads.set(upload.uploadId, upload)
        return ok(
          response,
          {
            uploadId: upload.uploadId,
            assetId: upload.assetId,
            partSize: 8 * 1024 * 1024,
            partCount: 1,
            expiresAt: '2099-01-01T00:00:00.000Z'
          },
          201
        )
      }
      const uploadMatch = /^\/uploads\/([^/]+)\/(parts|complete)$/.exec(rest)
      const upload = uploadMatch ? state.uploads.get(uploadMatch[1]) : undefined
      if (request.method === 'POST' && upload && uploadMatch[2] === 'parts')
        return ok(response, { parts: [{ partNumber: 1, url: `${base}/storage/upload/${upload.uploadId}/1` }] })
      if (request.method === 'POST' && upload && uploadMatch[2] === 'complete') {
        if (upload.received !== upload.sizeBytes)
          state.violations.push(`upload completed with ${upload.received} of ${upload.sizeBytes} bytes stored`)
        const now = new Date().toISOString()
        const created = asset(base, {
          id: upload.assetId,
          title: upload.title,
          mime: upload.mime,
          sizeBytes: upload.sizeBytes,
          width: 1,
          height: 1,
          createdAt: now,
          updatedAt: now
        })
        state.assets.unshift(created)
        return ok(response, { asset: created, jobId: randomUUID() })
      }
      return json(response, 404, { code: 404, msg: 'Not found', data: null })
    }
    response.writeHead(404)
    response.end()
  }

  // ── 协作服务的替身：真实的 Hocuspocus，只认上面发出的令牌和已有的文档 ──
  const hocuspocus = new Hocuspocus({
    quiet: true,
    async onAuthenticate({ token, documentName }) {
      const known = [...state.docs.keys()].some(id => documentNameOf(id) === documentName)
      if (token !== COLLAB_TOKEN || !known) throw Object.assign(new Error(''), { reason: 'invalid' })
    }
  })
  const sockets = new WebSocketServer({ noServer: true })
  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, base)
    state.requests.push(`WS ${url.pathname}`)
    if (state.offline || state.collabDown || url.pathname !== '/collab') return socket.destroy()
    sockets.handleUpgrade(request, socket, head, client => {
      const connection = hocuspocus.handleConnection(client, new Request(url))
      client.on('message', data =>
        connection.handleMessage(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
      )
      client.on('pong', () => connection.touch())
      client.on('close', (code, reason) => connection.handleClose({ code, reason: reason.toString() }))
      client.on('error', () => undefined)
    })
  })

  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${server.address().port}`
  state.assets.push(
    asset(base, { title: 'Harbor at dawn', sizeBytes: 3 * 1024 * 1024 }),
    asset(base, { title: 'Studio notes cover', sizeBytes: 1024 * 1024 })
  )
  return {
    base,
    state,
    credentials: { email: USER.email, password: 'correct-horse-battery' },
    desktop: {
      /** 扮演网页：人在浏览器里登录并确认后，服务端为这次登录发出一次性代码。 */
      approve({ state: attempt, codeChallenge }) {
        const code = randomBytes(24).toString('hex').slice(0, 32)
        state.desktopCodes.set(code, { state: attempt, codeChallenge })
        return code
      }
    },
    collab: {
      url: `ws://127.0.0.1:${server.address().port}/collab`,
      token: COLLAB_TOKEN,
      documentNameOf,
      /** 让协作服务连不上（断开现有连接并拒绝新的），或恢复。 */
      setDown(down) {
        state.collabDown = down
        if (down) for (const client of sockets.clients) client.terminate()
      }
    },
    async close() {
      for (const client of sockets.clients) client.terminate()
      server.closeAllConnections()
      await new Promise(resolve => server.close(resolve))
    }
  }
}
