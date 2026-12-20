import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import type { ChildProcess } from 'node:child_process'

import { collabDocumentName } from '@libs/asset-contract'
import { DOC_FRAGMENT } from '@libs/doc-schema'
import { createCollabSession } from '@libs/doc-schema/collab'

import { createClient } from '../../lib/client'
import { contentRequests } from '../content'
import { docRequests } from '../docs'

// The simulator flows (apps/mobile/.maestro) run against scripts/testing/mobile-stub-api.mjs, and
// each try on a simulator costs a CI run. This spec asks that stand-in what the Library screen
// asks, through the real content requests, so every response is checked against the contracts
// and the search and filters behave like the server's. (Signing in with the app's real client is
// covered in libs/auth-client-native.)
const ORGANIZATION = 'org_mobile_e2e'
const scope = { organizationId: ORGANIZATION }
let stub: ChildProcess
let base: string
let cookie: string

beforeAll(async () => {
  stub = spawn(process.execPath, [resolve(__dirname, '../../../../../scripts/testing/mobile-stub-api.mjs')], {
    stdio: ['ignore', 'pipe', 'inherit']
  })
  base = await new Promise<string>((ready, reject) => {
    stub.once('error', reject)
    stub.stdout?.once('data', (line: Buffer) => ready((JSON.parse(line.toString()) as { base: string }).base))
  })
  const signedIn = await fetch(`${base}/api/auth/sign-in/email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'mobile@example.test', password: 'correct-horse-battery' })
  })
  cookie = (signedIn.headers.get('set-cookie') ?? '').split(';')[0] ?? ''
})

afterAll(() => {
  stub.kill('SIGTERM')
})

const client = (sessionCookie: string) =>
  createClient({
    runtime: 'mobile',
    baseURL: `${base}/api/v1`,
    withCredentials: false,
    auth: { getAccessToken: () => sessionCookie || undefined, headerName: 'Cookie', format: value => value }
  })

describe('mobile e2e stand-in server, asked through the content requests', () => {
  it('refuses content requests without the session cookie', async () => {
    await expect(contentRequests.listAssets(client(''), scope)).rejects.toBeDefined()
  })

  it('lists, searches and filters the Library with contract-valid responses', async () => {
    const api = client(cookie)
    const titles = async (filter: Parameters<typeof contentRequests.listAssets>[1]) =>
      (await contentRequests.listAssets(api, filter)).items.map(asset => asset.title)
    const { items: projects } = await contentRequests.listProjects(api, scope)
    const { items: tags } = await contentRequests.listTags(api, scope)
    const podcast = projects.find(project => project.name === 'Podcast')?.id
    const cover = tags.find(tag => tag.name === 'cover')?.id
    expect(podcast).toBeDefined()
    expect(cover).toBeDefined()

    expect(await titles(scope)).toEqual([
      'Harbor at dawn',
      'Launch teaser',
      'Episode 12 raw',
      'Studio notes',
      'Harbor at night',
      'Old trailer'
    ])
    expect(await titles({ ...scope, q: 'night' })).toEqual(['Harbor at night'])
    expect(await titles({ ...scope, types: ['video'] })).toEqual(['Launch teaser', 'Old trailer'])
    expect(await titles({ ...scope, projectId: podcast })).toEqual(['Episode 12 raw', 'Old trailer'])
    expect(await titles({ ...scope, projectId: 'none' })).toEqual(['Studio notes', 'Harbor at night'])
    expect(await titles({ ...scope, projectId: podcast, tagIds: cover ? [cover] : [] })).toEqual(['Old trailer'])
    const last30Days = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
    expect(await titles({ ...scope, projectId: podcast, createdFrom: last30Days })).toEqual(['Episode 12 raw'])
  })

  it('answers Home and Activity: the latest assets, and no jobs running', async () => {
    const api = client(cookie)

    const recent = await contentRequests.listAssets(api, { ...scope, limit: 6 })
    const jobs = await contentRequests.listJobs(api, { ...scope, limit: 30 })

    expect(recent.items.map(asset => asset.title)).toContain('Harbor at dawn')
    expect(jobs.items).toEqual([])
  })

  it('returns an asset with its original version', async () => {
    const api = client(cookie)
    const [first] = (await contentRequests.listAssets(api, scope)).items

    const detail = await contentRequests.getAsset(api, { ...scope, id: first?.id ?? '' })

    expect(detail.title).toBe('Harbor at dawn')
    expect(detail.versions.map(version => version.kind)).toEqual(['original'])
  })

  it('opens the seeded document over the real collaboration protocol and takes an edit', async () => {
    const api = client(cookie)
    const notes = (await contentRequests.listAssets(api, { ...scope, types: ['doc'] })).items[0]
    const doc = await docRequests.get(api, { ...scope, id: notes?.id ?? '' })
    expect(doc).toMatchObject({ title: 'Studio notes', role: 'owner', deletedAt: null })

    const session = createCollabSession({
      endpoint: `${base.replace(/^http/, 'ws')}/collab`,
      documentName: collabDocumentName(ORGANIZATION, doc.id),
      fetchToken: () => docRequests.collabToken(api, { ...scope, id: doc.id }),
      WebSocketPolyfill: WebSocket
    })
    try {
      await vi.waitFor(() => expect(session.state.synced).toBe(true), { timeout: 5000 })
      const fragment = session.document.getXmlFragment(DOC_FRAGMENT)
      expect(session.state.canEdit).toBe(true)
      expect(fragment.toString()).toContain('Notes from the studio session')

      // What the phone types reaches the server and is confirmed.
      const paragraph = fragment.get(0)
      session.document.transact(() => fragment.insert(1, [paragraph.clone()]))
      await vi.waitFor(() => expect(session.state.pendingChanges).toBe(false), { timeout: 5000 })
      expect(fragment.length).toBe(2)
    } finally {
      session.destroy()
    }
  })

  it('has no document behind an asset that is not one', async () => {
    const api = client(cookie)
    const [image] = (await contentRequests.listAssets(api, { ...scope, types: ['image'] })).items

    await expect(docRequests.get(api, { ...scope, id: image?.id ?? '' })).rejects.toBeDefined()
  })
})
