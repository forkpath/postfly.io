import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { crc32, deflateSync } from 'node:zlib'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'

/** The origin the e2e build of the extension is compiled against (see wxt.config.ts). */
const PORT = 4178
const HOST = '127.0.0.1'

export const ORIGIN = `http://${HOST}:${PORT}`
export const USER_CODE = 'ABCD2345'
export const ORGANIZATION_ID = '0b9f7c58-6c58-4c53-9d36-0d3a0a6a4a11'
/** A page with one image, to save from. */
export const GALLERY_URL = `${ORIGIN}/page/gallery`
export const GALLERY_TITLE = 'Gallery of the coast'
export const IMAGE_URL = `${ORIGIN}/img/coast.png`
/** An image address the page cannot read (the stub answers 404), as with a host that forbids cross-site reads. */
export const MISSING_IMAGE_URL = `${ORIGIN}/img/gone.png`
/** An address only the page could have read; the server cannot be asked for it. */
export const LOCAL_IMAGE_URL = `blob:${ORIGIN}/00000000-0000-4000-8000-000000000000`
const DEVICE_CODE = 'device-code-1'
const TOKEN = 'extension-session-token'

interface Seen {
  readonly method: string
  readonly path: string
  readonly authorization: string | undefined
  readonly cookie: string | undefined
  readonly body: string
}

/** One finished upload: what the extension asked for and the bytes it put into storage. */
export interface StoredUpload {
  readonly request: Record<string, unknown>
  readonly bytes: Buffer
}

/**
 * Stands in for the API, object storage, the web approval page and an ordinary web page while the
 * real extension build runs. The background worker's requests cannot be routed by Playwright, so
 * this listens on the origin the build was compiled against. There is one such port: the spec
 * files that use it run one after another (`workers: 1` in playwright.config.mts).
 */
export class StubServer {
  decision: 'pending' | 'approved' | 'denied' = 'pending'
  revoked = false
  /** While true the upload API answers 503, as during an outage. */
  uploadsDown = false
  readonly seen: Seen[] = []
  readonly stored: StoredUpload[] = []
  /** Downloads the extension asked the server to make, as sent. */
  readonly ingested: Array<Record<string, unknown>> = []
  /** The workspace's projects and tags, as the popup lists them. */
  readonly projects: Array<{ id: string; name: string }> = []
  readonly tags: Array<{ id: string; name: string }> = []
  /** The library, newest first: what the web Home would show. */
  readonly assets: Array<Record<string, unknown>> = []
  /** The sites the server says videos can be saved from, with their rules. Empty, as the product ships. */
  readonly videoSites: Array<Record<string, unknown>> = []
  /** Video downloads the extension asked the server to make, as sent. */
  readonly videos: Array<Record<string, unknown>> = []
  /** The image on the gallery page, as served. */
  readonly image = png(64, 48)
  private readonly uploads = new Map<string, { request: Record<string, unknown>; bytes: Buffer | null }>()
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
    this.uploadsDown = false
    this.seen.length = 0
    this.stored.length = 0
    this.ingested.length = 0
    this.videoSites.length = 0
    this.videos.length = 0
    this.projects.length = 0
    this.tags.length = 0
    this.assets.length = 0
    this.uploads.clear()
  }

  /** Like the API: a project or tag the workspace does not have is refused. */
  private knows(request: Record<string, unknown>): boolean {
    const projectId = request['projectId']
    const tagIds = (request['tagIds'] as string[] | undefined) ?? []
    return (
      (projectId == null || this.projects.some(project => project.id === projectId)) &&
      tagIds.every(id => this.tags.some(tag => tag.id === id))
    )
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
    const raw = Buffer.concat(chunks)
    const body = raw.toString('utf8')
    this.seen.push({ method, path, authorization, cookie: request.headers.cookie, body })

    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      response.writeHead(status, {
        'content-type': 'application/json',
        'access-control-allow-origin': request.headers.origin ?? '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
        'access-control-expose-headers': 'etag',
        ...headers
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
    if (path === '/api/auth/organization/list') {
      return signedIn ? json(200, [{ id: ORGANIZATION_ID, name: 'Mina', slug: 'mina' }]) : json(401, null)
    }

    if (path === '/page/gallery') {
      response.writeHead(200, { 'content-type': 'text/html' })
      return void response.end(GALLERY_PAGE)
    }
    if (path === '/img/coast.png') {
      response.writeHead(200, { 'content-type': 'image/png' })
      return void response.end(this.image)
    }
    if (path.startsWith('/img/')) return json(404, null)
    // Pages of a pretend video site: /watch/<n> and /clip/<n> have a player, the others do not.
    if (/^\/(watch|clip|feed)(\/|$)/.test(path)) {
      response.writeHead(200, { 'content-type': 'text/html' })
      return void response.end(VIDEO_PAGE(path, /^\/(watch|clip)\/\d+$/.test(path)))
    }
    if (path === '/api/v1/video-sites') return json(200, { sites: this.videoSites })
    if (path === `/api/v1/organizations/${ORGANIZATION_ID}/ingest/video` && method === 'POST') {
      if (!signedIn) return json(401, null)
      const asked = JSON.parse(body) as Record<string, unknown>
      if (!this.knows(asked)) return json(400, UNKNOWN_FILING)
      // Like the API: only a video page of a site that is switched on is accepted.
      const address = new URL(String(asked['url']))
      const offered = this.videoSites.some(
        rule =>
          (rule['hosts'] as string[]).includes(address.hostname) &&
          (rule['pages'] as string[]).some(source => new RegExp(source).test(address.pathname + address.search))
      )
      if (!offered) return json(400, { code: 400, msg: 'site_not_enabled', data: null })
      if (!this.videos.some(earlier => earlier['id'] === asked['id'])) this.videos.push(asked)
      return json(202, { jobId: asked['id'] })
    }

    const storage = /^\/stub\/storage\/([^/]+)\/1$/.exec(path)
    if (storage && method === 'PUT') {
      const upload = this.uploads.get(storage[1] ?? '')
      if (!upload) return json(404, null)
      upload.bytes = raw
      return json(200, null, { etag: '"part-1"' })
    }

    const uploads = `/api/v1/organizations/${ORGANIZATION_ID}/uploads`
    if (path.startsWith(uploads)) {
      if (!signedIn) return json(401, null)
      if (this.uploadsDown) return json(503, null)
      const [, uploadId = '', step] = path.slice(uploads.length).split('/')
      if (!uploadId) {
        const id = randomUUID()
        const asked = JSON.parse(body) as Record<string, unknown>
        if (!this.knows(asked)) return json(400, UNKNOWN_FILING)
        this.uploads.set(id, { request: asked, bytes: null })
        return json(201, {
          uploadId: id,
          assetId: randomUUID(),
          partSize: 8 * 1024 * 1024,
          partCount: 1,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString()
        })
      }
      const upload = this.uploads.get(uploadId)
      if (!upload) return json(404, null)
      if (step === 'parts') {
        return json(200, { parts: [{ partNumber: 1, url: `${ORIGIN}/stub/storage/${uploadId}/1` }] })
      }
      if (step === 'complete' && upload.bytes) {
        this.stored.push({ request: upload.request, bytes: upload.bytes })
        const asset = ASSET(upload.request, upload.bytes.length)
        this.assets.unshift(asset)
        return json(200, { asset, jobId: randomUUID() })
      }
      return json(400, null)
    }
    if (path === `/api/v1/organizations/${ORGANIZATION_ID}/ingest/image` && method === 'POST') {
      if (!signedIn) return json(401, null)
      if (this.uploadsDown) return json(503, null)
      const asked = JSON.parse(body) as Record<string, unknown>
      if (!this.knows(asked)) return json(400, UNKNOWN_FILING)
      // Like the API: the same id again answers the same job and starts nothing new.
      if (!this.ingested.some(earlier => earlier['id'] === asked['id'])) this.ingested.push(asked)
      return json(202, { jobId: asked['id'] })
    }
    const organization = `/api/v1/organizations/${ORGANIZATION_ID}`
    if (path === `${organization}/projects` || path === `${organization}/tags` || path === `${organization}/assets`) {
      if (!signedIn) return json(401, null)
      const now = new Date().toISOString()
      if (path.endsWith('/assets')) {
        const limit = Number(new URL(request.url ?? '/', ORIGIN).searchParams.get('limit') ?? 50)
        return json(200, { items: this.assets.slice(0, limit), nextCursor: null })
      }
      if (path.endsWith('/tags') && method === 'POST') {
        const tag = { id: randomUUID(), name: String((JSON.parse(body) as { name: unknown }).name) }
        this.tags.push(tag)
        return json(201, { ...tag, color: null, createdAt: now })
      }
      if (path.endsWith('/tags')) {
        return json(200, { items: this.tags.map(tag => ({ ...tag, color: null, createdAt: now })) })
      }
      return json(200, {
        items: this.projects.map((project, sortOrder) => ({
          ...project,
          color: null,
          sortOrder,
          createdAt: now,
          updatedAt: now
        }))
      })
    }
    if (path === '/api/auth/sign-out') {
      this.revoked = true
      return json(200, { success: true })
    }
    return json(200, null)
  }
}

const VIDEO_PAGE = (path: string, player: boolean) => `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8" /><title>Harbor at dawn ${path}</title></head>
  <body>
    <h1>Harbor at dawn</h1>
    ${player ? '<video class="player" width="320" height="180"></video>' : '<p>No player on this page.</p>'}
  </body>
</html>`

const SESSION = () => {
  const now = new Date().toISOString()
  return {
    session: {
      id: 'session-1',
      userId: 'user-1',
      activeOrganizationId: ORGANIZATION_ID,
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

/** The API's answer to a project or tag the workspace does not have. */
const UNKNOWN_FILING = { code: 400, msg: 'Content: unknown_project_or_tag', data: null }

const APPROVAL_PAGE = `<!doctype html><html><body>
<h1>Approve ${USER_CODE}</h1>
<button id="approve" onclick="fetch('/stub/approve',{method:'POST'}).then(()=>document.title='approved')">Approve</button>
<button id="deny" onclick="fetch('/stub/deny',{method:'POST'}).then(()=>document.title='denied')">Deny</button>
</body></html>`

const ASSET = (request: Record<string, unknown>, sizeBytes: number) => {
  const now = new Date().toISOString()
  return {
    id: randomUUID(),
    type: 'image',
    title: String(request['filename']),
    projectId: request['projectId'] ?? null,
    source: request['source'],
    sourceUrl: request['sourceUrl'] ?? null,
    sourceTitle: request['sourceTitle'] ?? null,
    status: 'processing',
    mime: request['mime'],
    sizeBytes,
    durationMs: null,
    width: null,
    height: null,
    tagIds: request['tagIds'] ?? [],
    duplicateOfId: null,
    thumbnailUrl: null,
    deletedAt: null,
    createdBy: 'user-1',
    createdAt: now,
    updatedAt: now
  }
}

const GALLERY_PAGE = `<!doctype html><html><head><title>${GALLERY_TITLE}</title></head><body>
<h1>Coast</h1>
<p id="note">The path follows the cliff for <a href="/page/gallery#map">three miles</a>.</p>
<img id="photo" src="/img/coast.png" width="320" height="240" alt="Coast">
<p id="aside" onclick="window.__clicked = true">Bring water.</p>
<script>window.__pageScriptRan = true</script>
</body></html>`

/** A valid PNG of the given size (one flat colour), so the test can tell the original from a re-encode. */
function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const checksum = Buffer.alloc(4)
    checksum.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, checksum])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x7a)])
  const pixels = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0))
  ])
}
