import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

// 移动端端到端测试用的服务端替身：只实现登录、工作区、Library（浏览、搜索、筛选、详情）用到的接口。
// 它按真实服务端的规矩检查请求：业务接口必须带登录时发下去的会话 cookie，否则 401。
// 这样模拟器上测到的是应用真实的登录、cookie 保存和请求代码。会话只看请求带来的 cookie，
// 替身自己不记「谁登录了」：应用数据被清空后的下一个流程自然就是未登录。
const SESSION_COOKIE = 'postfly.session_token'
const SESSION_TOKEN = 'stub-mobile-session'
const ORGANIZATION_ID = 'org_mobile_e2e'
const DAY = 24 * 60 * 60 * 1000

export const MOBILE_STUB_CREDENTIALS = { email: 'mobile@example.test', password: 'correct-horse-battery' }

const USER = {
  id: 'user_mobile_e2e',
  name: 'Mobile Tester',
  email: MOBILE_STUB_CREDENTIALS.email,
  emailVerified: true,
  image: null,
  role: 'user',
  banned: false,
  twoFactorEnabled: false,
  isAnonymous: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z'
}
const ORGANIZATION = {
  id: ORGANIZATION_ID,
  name: 'Mobile workspace',
  slug: 'mobile-workspace',
  logo: null,
  metadata: null,
  createdAt: '2026-12-01T00:00:00.000Z'
}
const MEMBER = {
  id: 'member_mobile_e2e',
  organizationId: ORGANIZATION_ID,
  userId: USER.id,
  role: 'owner',
  createdAt: '2026-12-01T00:00:00.000Z',
  user: { id: USER.id, name: USER.name, email: USER.email, image: null }
}
const PROJECTS = [
  { id: '10000000-0000-4000-8000-000000000001', name: 'Launch', sortOrder: 0 },
  { id: '10000000-0000-4000-8000-000000000002', name: 'Podcast', sortOrder: 1 }
].map(project => ({
  ...project,
  color: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z'
}))
const TAGS = [
  { id: '20000000-0000-4000-8000-000000000001', name: 'cover' },
  { id: '20000000-0000-4000-8000-000000000002', name: 'draft' }
].map(tag => ({ ...tag, color: null, createdAt: '2026-12-01T00:00:00.000Z' }))
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

/** 固定的六条资产：类型、项目、标签和创建时间各不相同，供搜索和筛选区分。创建时间相对启动时刻。 */
function seedAssets(base, now) {
  const rows = [
    ['Harbor at dawn', 'image', 'image/png', 0, [0], 0],
    ['Launch teaser', 'video', 'video/mp4', 0, [], 2],
    ['Episode 12 raw', 'audio', 'audio/mpeg', 1, [1], 5],
    ['Studio notes', 'doc', 'application/vnd.postfly.doc', null, [1], 12],
    ['Harbor at night', 'image', 'image/jpeg', null, [], 45],
    ['Old trailer', 'video', 'video/mp4', 1, [0], 200]
  ]
  return rows.map(([title, type, mime, project, tags, daysAgo], index) => {
    const createdAt = new Date(now - daysAgo * DAY - index * 1000).toISOString()
    const visual = type === 'image' || type === 'video'
    return {
      id: `30000000-0000-4000-8000-00000000000${index + 1}`,
      type,
      title,
      projectId: project === null ? null : PROJECTS[project].id,
      source: 'upload',
      sourceUrl: null,
      sourceTitle: null,
      status: 'ready',
      mime,
      sizeBytes: (index + 1) * 1024 * 1024,
      durationMs: type === 'video' || type === 'audio' ? 61_000 : null,
      width: visual ? 1280 : null,
      height: visual ? 720 : null,
      tagIds: tags.map(tag => TAGS[tag].id),
      duplicateOfId: null,
      thumbnailUrl: visual ? `${base}/storage/thumbnail.png` : null,
      deletedAt: null,
      createdBy: USER.id,
      createdAt,
      updatedAt: createdAt
    }
  })
}

const csv = value => (value ? value.split(',').filter(Boolean) : [])

/** 与服务端相同的筛选语义：各条件之间是「并且」，多个标签要求同时具备。 */
export function filterAssets(assets, params) {
  const types = [...csv(params.get('types')), ...csv(params.get('type'))]
  const tagIds = [...csv(params.get('tagIds')), ...csv(params.get('tagId'))]
  const projectId = params.get('projectId')
  const q = params.get('q')?.trim().toLowerCase()
  const from = params.get('createdFrom')
  const to = params.get('createdTo')
  return assets.filter(
    asset =>
      (types.length === 0 || types.includes(asset.type)) &&
      (!projectId || (projectId === 'none' ? asset.projectId === null : asset.projectId === projectId)) &&
      tagIds.every(id => asset.tagIds.includes(id)) &&
      (!q || asset.title.toLowerCase().includes(q)) &&
      (!from || asset.createdAt >= from) &&
      (!to || asset.createdAt <= to)
  )
}

async function readJson(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const text = Buffer.concat(chunks).toString()
  return text ? JSON.parse(text) : {}
}

export async function startMobileStubApi(port = 0) {
  const state = {
    activeOrganizationId: null,
    /** 每个请求一条。 */
    requests: [],
    /** 替身没有实现的请求（返回了 404）：流程失败时先看这里。 */
    unknown: [],
    /** 不该出现的请求（例如业务接口没带会话 cookie）。结束前断言为空。 */
    violations: []
  }
  let base = ''
  let assets = []

  const json = (response, status, body, headers = {}) => {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers })
    response.end(JSON.stringify(body))
  }
  const ok = (response, data) => json(response, 200, { code: 0, msg: 'ok', data })
  const hasSession = request =>
    (request.headers.cookie ?? '').split(/;\s*/).includes(`${SESSION_COOKIE}=${SESSION_TOKEN}`)
  const missing = (response, route) => {
    state.unknown.push(route)
    return json(response, 404, { code: 404, msg: 'No fixture for this request', message: 'No fixture', data: null })
  }

  const server = createServer((request, response) => {
    void handle(request, response).catch(error => {
      state.violations.push(`handler failed: ${error?.message ?? error}`)
      if (!response.headersSent) response.writeHead(500)
      response.end()
    })
  })

  async function handle(request, response) {
    const url = new URL(request.url, base)
    const route = `${request.method} ${url.pathname}`
    state.requests.push({ method: request.method, path: url.pathname, query: url.search, session: hasSession(request) })

    if (request.method === 'GET' && url.pathname.startsWith('/storage/')) {
      response.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': PNG.length })
      response.end(PNG)
      return
    }

    // ── 登录（Better Auth） ──
    if (route === 'POST /api/auth/sign-in/email') {
      const body = await readJson(request)
      if (body.email !== MOBILE_STUB_CREDENTIALS.email || body.password !== MOBILE_STUB_CREDENTIALS.password)
        return json(response, 401, { message: 'Invalid email or password', code: 'INVALID_EMAIL_OR_PASSWORD' })
      return json(
        response,
        200,
        { redirect: false, token: SESSION_TOKEN, user: USER },
        { 'Set-Cookie': `${SESSION_COOKIE}=${SESSION_TOKEN}; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax` }
      )
    }
    if (route === 'GET /api/auth/get-session') {
      if (!hasSession(request)) return json(response, 200, null)
      return json(response, 200, {
        session: {
          id: 'session_mobile_e2e',
          userId: USER.id,
          token: SESSION_TOKEN,
          activeOrganizationId: state.activeOrganizationId,
          expiresAt: '2099-01-01T00:00:00.000Z',
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z'
        },
        user: USER
      })
    }
    if (route === 'POST /api/auth/sign-out')
      return json(
        response,
        200,
        { success: true },
        { 'Set-Cookie': `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax` }
      )
    if (url.pathname.startsWith('/api/auth/organization/')) {
      // 未登录的启动页也会问这两个接口；与真实服务端一样答 null。
      const signedOutProbe = ['get-full-organization', 'get-active-member'].some(name => url.pathname.endsWith(name))
      if (!hasSession(request)) {
        if (request.method === 'GET' && signedOutProbe) return json(response, 200, null)
        return json(response, 401, { message: 'Unauthorized', code: 'UNAUTHORIZED' })
      }
      const active = state.activeOrganizationId === ORGANIZATION_ID
      if (route === 'GET /api/auth/organization/list') return json(response, 200, [ORGANIZATION])
      if (route === 'POST /api/auth/organization/set-active') {
        const body = await readJson(request)
        state.activeOrganizationId = body.organizationId === ORGANIZATION_ID ? ORGANIZATION_ID : null
        return json(response, 200, state.activeOrganizationId ? ORGANIZATION : null)
      }
      if (route === 'GET /api/auth/organization/get-full-organization')
        return json(response, 200, active ? { ...ORGANIZATION, members: [MEMBER], invitations: [] } : null)
      if (route === 'GET /api/auth/organization/get-active-member') return json(response, 200, active ? MEMBER : null)
      if (route === 'GET /api/auth/organization/list-user-invitations') return json(response, 200, [])
      return missing(response, route)
    }
    if (url.pathname.startsWith('/api/auth/')) return missing(response, route)

    // ── 业务接口 ──
    if (url.pathname.startsWith('/api/v1/')) {
      if (route === 'GET /api/v1/flags') return ok(response, { flags: {} })
      if (!hasSession(request)) {
        state.violations.push(`${route} without the session cookie`)
        return json(response, 401, { code: 401, msg: 'Unauthorized', data: null })
      }
      if (route === 'GET /api/v1/billing/me') return ok(response, [])
      const scope = `/api/v1/organizations/${ORGANIZATION_ID}`
      if (request.method !== 'GET' || !url.pathname.startsWith(`${scope}/`)) return missing(response, route)
      const rest = url.pathname.slice(scope.length)
      if (rest === '/assets') {
        const limit = Number(url.searchParams.get('limit') ?? 50)
        return ok(response, { items: filterAssets(assets, url.searchParams).slice(0, limit), nextCursor: null })
      }
      if (rest === '/projects') return ok(response, { items: PROJECTS })
      // Home 和 Activity 会问处理任务；种子数据里没有正在处理的任务。
      if (rest === '/jobs') return ok(response, { items: [], nextCursor: null })
      if (rest === '/tags') return ok(response, { items: TAGS })
      const detail = /^\/assets\/([^/]+)$/.exec(rest)
      const found = detail ? assets.find(asset => asset.id === detail[1]) : undefined
      if (found)
        return ok(response, {
          ...found,
          versions: [
            {
              id: found.id.replace(/^3/, '4'),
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
      return missing(response, route)
    }
    return missing(response, route)
  }

  await new Promise((resolveReady, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolveReady)
  })
  base = `http://127.0.0.1:${server.address().port}`
  assets = seedAssets(base, Date.now())
  return {
    base,
    port: server.address().port,
    state,
    async close() {
      server.closeAllConnections()
      await new Promise(resolveClosed => server.close(resolveClosed))
    }
  }
}

// 直接运行：启动后在标准输出打印一行 JSON（地址），供别的进程里的测试连接；收到 SIGTERM 退出。
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stub = await startMobileStubApi(Number(process.env.PORT ?? 0))
  console.log(JSON.stringify({ base: stub.base }))
  process.on('SIGTERM', () => void stub.close().then(() => process.exit(0)))
}
