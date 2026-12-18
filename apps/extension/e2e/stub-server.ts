import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'

/** The origin the e2e build of the extension is compiled against (see wxt.config.ts). */
const PORT = 4178
const HOST = '127.0.0.1'

export const USER_CODE = 'ABCD2345'
const DEVICE_CODE = 'device-code-1'
const TOKEN = 'extension-session-token'

interface Seen {
  readonly method: string
  readonly path: string
  readonly authorization: string | undefined
  readonly cookie: string | undefined
  readonly body: string
}

/**
 * Stands in for the API and the web approval page while the real extension build signs in.
 * The background worker's requests cannot be routed by Playwright, so this listens on the
 * origin the build was compiled against. Only this spec file may use it (one port).
 */
export class SignInServer {
  decision: 'pending' | 'approved' | 'denied' = 'pending'
  revoked = false
  readonly seen: Seen[] = []
  private server: Server | undefined

  async start(): Promise<void> {
    const server = createServer((request, response) => void this.handle(request, response))
    this.server = server
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(PORT, HOST, resolve)
    })
  }

  async stop(): Promise<void> {
    const server = this.server
    if (!server) return
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }

  reset(): void {
    this.decision = 'pending'
    this.revoked = false
    this.seen.length = 0
  }

  requests(path: string): Seen[] {
    return this.seen.filter(request => request.path === path)
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    const path = new URL(request.url ?? '/', `http://${HOST}:${PORT}`).pathname
    const method = request.method ?? 'GET'
    const authorization = request.headers.authorization
    this.seen.push({
      method,
      path,
      authorization,
      cookie: request.headers.cookie,
      body: Buffer.concat(chunks).toString('utf8')
    })

    const json = (status: number, body: unknown) => {
      response.writeHead(status, {
        'content-type': 'application/json',
        'access-control-allow-origin': request.headers.origin ?? '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*'
      })
      response.end(JSON.stringify(body))
    }
    const signedIn = authorization === `Bearer ${TOKEN}` && !this.revoked

    if (method === 'OPTIONS') return json(204, null)
    if (path === `/auth/device/${USER_CODE}`) {
      response.writeHead(200, { 'content-type': 'text/html' })
      return void response.end(APPROVAL_PAGE)
    }
    if (path === '/stub/approve' || path === '/stub/deny') {
      this.decision = path === '/stub/approve' ? 'approved' : 'denied'
      return json(200, { success: true })
    }
    if (path === '/api/auth/device/code') {
      return json(200, { device_code: DEVICE_CODE, user_code: USER_CODE, expires_in: 600, interval: 1 })
    }
    if (path === '/api/auth/device/token') {
      if (this.decision === 'approved') return json(200, { access_token: TOKEN, token_type: 'Bearer' })
      return json(400, { error: this.decision === 'denied' ? 'access_denied' : 'authorization_pending' })
    }
    if (path === '/api/auth/get-session') return json(200, signedIn ? SESSION() : null)
    if (path === '/api/auth/sign-out') {
      this.revoked = true
      return json(200, { success: true })
    }
    return json(200, null)
  }
}

const SESSION = () => {
  const now = new Date().toISOString()
  return {
    session: {
      id: 'session-1',
      userId: 'user-1',
      token: TOKEN,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      createdAt: now,
      updatedAt: now
    },
    user: {
      id: 'user-1',
      name: 'Mina',
      email: 'mina@example.test',
      emailVerified: true,
      createdAt: now,
      updatedAt: now
    }
  }
}

const APPROVAL_PAGE = `<!doctype html><html><body>
<h1>Approve ${USER_CODE}</h1>
<button id="approve" onclick="fetch('/stub/approve',{method:'POST'}).then(()=>document.title='approved')">Approve</button>
<button id="deny" onclick="fetch('/stub/deny',{method:'POST'}).then(()=>document.title='denied')">Deny</button>
</body></html>`
