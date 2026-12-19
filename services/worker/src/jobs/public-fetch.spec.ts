import { createServer } from 'node:http'
import type { PublicFetchOptions } from './public-fetch'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { fetchPublic, isPublicAddress, PublicFetchError } from './public-fetch'

const PNG = Buffer.from('89504e470d0a1a0a', 'hex')

let server: Server
let origin = ''
const seen: IncomingMessage['headers'][] = []

function route(request: IncomingMessage, response: ServerResponse): void {
  seen.push(request.headers)
  const path = request.url ?? '/'
  const image = (body: Buffer, headers: Record<string, string> = {}) => {
    response.writeHead(200, { 'content-type': 'image/png; charset=binary', ...headers })
    response.end(body)
  }
  const routes: Record<string, () => void> = {
    '/image.png': () => image(PNG),
    '/page': () => response.writeHead(200, { 'content-type': 'text/html' }).end('<html></html>'),
    '/gbk-page': () => response.writeHead(200, { 'content-type': 'text/html; Charset="GBK"' }).end('<html></html>'),
    '/untyped': () => response.writeHead(200).end(PNG),
    '/declared-large': () => image(PNG, { 'content-length': '9999999' }),
    '/large': () => {
      // No length is announced: the cap has to hold while the body streams in.
      response.writeHead(200, { 'content-type': 'image/png', 'transfer-encoding': 'chunked' })
      response.write(Buffer.alloc(600))
      response.end(Buffer.alloc(600))
    },
    '/missing': () => response.writeHead(404).end(),
    '/forbidden': () => response.writeHead(403).end(),
    '/broken': () => response.writeHead(503).end(),
    '/busy': () => response.writeHead(429).end(),
    '/hop1': () => response.writeHead(302, { location: '/hop2' }).end(),
    '/hop2': () => response.writeHead(301, { location: `${origin}/image.png` }).end(),
    '/loop': () => response.writeHead(302, { location: '/loop' }).end(),
    '/to-private': () => response.writeHead(302, { location: 'http://10.0.0.5/secret.png' }).end(),
    '/to-metadata': () => response.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data' }).end(),
    '/to-file': () => response.writeHead(302, { location: 'file:///etc/passwd' }).end(),
    '/slow': () => undefined
  }
  const handler = routes[path] ?? routes['/missing']
  handler?.()
}

beforeAll(async () => {
  server = createServer(route)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
})

/** The test server is on this machine; only it is let through. Everything else keeps the real rule. */
const options: PublicFetchOptions = {
  maxBytes: 1000,
  timeoutMs: 5000,
  accepts: type => type.startsWith('image/'),
  allowAddress: address => address === '127.0.0.1' || isPublicAddress(address)
}

async function failure(path: string, overrides: Partial<PublicFetchOptions> = {}): Promise<PublicFetchError> {
  const address = path.startsWith('/') ? origin + path : path
  const error: unknown = await fetchPublic(address, { ...options, ...overrides }).catch((thrown: unknown) => thrown)
  expect(error).toBeInstanceOf(PublicFetchError)
  return error as PublicFetchError
}

describe('@m1.3 C-1.1 isPublicAddress', () => {
  it.each(['8.8.8.8', '93.184.216.34', '172.15.255.255', '172.32.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'])(
    'lets %s through',
    address => {
      expect(isPublicAddress(address)).toBe(true)
    }
  )

  it.each([
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '127.0.0.1',
    '127.255.255.254',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '::ffff:7f00:1',
    '64:ff9b::7f00:1',
    '2002:7f00:1::',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'ff02::1',
    'localhost',
    'example.com',
    ''
  ])('refuses %s', address => {
    expect(isPublicAddress(address)).toBe(false)
  })
})

describe('@m1.3 C-1.1 fetchPublic', () => {
  it('downloads an image and reports its type without parameters, sending the page as Referer and no cookies', async () => {
    seen.length = 0
    const file = await fetchPublic(`${origin}/image.png`, { ...options, referer: 'https://example.com/gallery' })

    expect(file.bytes.equals(PNG)).toBe(true)
    expect(file.contentType).toBe('image/png')
    expect(file.url).toBe(`${origin}/image.png`)
    expect(seen[0]).toMatchObject({ referer: 'https://example.com/gallery' })
    expect(seen[0]).not.toHaveProperty('cookie')
    expect(seen[0]).not.toHaveProperty('authorization')
  })

  it('@m1.4 C-3.2 fetches a page when asked for one, and reports the character set the server named', async () => {
    seen.length = 0
    const page = { ...options, accept: 'text/html', accepts: (type: string) => type === 'text/html' }

    const named = await fetchPublic(`${origin}/gbk-page`, page)
    expect(named).toMatchObject({ contentType: 'text/html', charset: 'gbk' })
    expect(seen[0]).toMatchObject({ accept: 'text/html' })

    expect((await fetchPublic(`${origin}/page`, page)).charset).toBeNull()
  })

  it('follows redirects and says where it ended', async () => {
    const file = await fetchPublic(`${origin}/hop1`, options)
    expect(file.url).toBe(`${origin}/image.png`)
    expect(file.bytes.equals(PNG)).toBe(true)
  })

  it('gives up after too many redirects', async () => {
    await expect(failure('/loop')).resolves.toMatchObject({ code: 'fetch_redirects', retry: false })
    await expect(failure('/hop1', { maxRedirects: 1 })).resolves.toMatchObject({ code: 'fetch_redirects' })
  })

  it('refuses this machine, private networks and the cloud metadata address', async () => {
    // Without the test allowance the local server itself is off limits, by address and by name.
    await expect(failure('/image.png', { allowAddress: undefined })).resolves.toMatchObject({
      code: 'fetch_blocked',
      retry: false
    })
    const port = new URL(origin).port
    await expect(failure(`http://localhost:${port}/image.png`, { allowAddress: undefined })).resolves.toMatchObject({
      code: 'fetch_blocked'
    })
    await expect(failure('http://[::1]/image.png')).resolves.toMatchObject({ code: 'fetch_blocked' })
    await expect(failure('http://192.168.0.10/image.png')).resolves.toMatchObject({ code: 'fetch_blocked' })
    await expect(failure('http://169.254.169.254/latest/meta-data')).resolves.toMatchObject({ code: 'fetch_blocked' })
    // Other ways of writing 127.0.0.1 end up as the same address.
    await expect(failure('http://2130706433/', { allowAddress: undefined })).resolves.toMatchObject({
      code: 'fetch_blocked'
    })
    await expect(failure('http://0x7f.1/', { allowAddress: undefined })).resolves.toMatchObject({
      code: 'fetch_blocked'
    })
  })

  it('checks every redirect again', async () => {
    await expect(failure('/to-private')).resolves.toMatchObject({ code: 'fetch_blocked', retry: false })
    await expect(failure('/to-metadata')).resolves.toMatchObject({ code: 'fetch_blocked' })
    await expect(failure('/to-file')).resolves.toMatchObject({ code: 'fetch_blocked' })
  })

  it('refuses addresses that are not plain http(s) or carry credentials', async () => {
    await expect(failure('file:///etc/passwd')).resolves.toMatchObject({ code: 'fetch_blocked' })
    await expect(failure('ftp://example.com/a.png')).resolves.toMatchObject({ code: 'fetch_blocked' })
    await expect(failure('not an address')).resolves.toMatchObject({ code: 'fetch_blocked' })
    const withPassword = origin.replace('http://', 'http://user:secret@')
    await expect(failure(`${withPassword}/image.png`)).resolves.toMatchObject({ code: 'fetch_blocked' })
  })

  it('refuses what is not an image', async () => {
    await expect(failure('/page')).resolves.toMatchObject({ code: 'fetch_not_image', retry: false })
    await expect(failure('/untyped')).resolves.toMatchObject({ code: 'fetch_not_image' })
  })

  it('stops at the size limit, whether or not the server announces the length', async () => {
    await expect(failure('/declared-large')).resolves.toMatchObject({ code: 'fetch_too_large', retry: false })
    await expect(failure('/large')).resolves.toMatchObject({ code: 'fetch_too_large', retry: false })
  })

  it('tells a final refusal from one worth another attempt', async () => {
    await expect(failure('/missing')).resolves.toMatchObject({ code: 'fetch_refused', retry: false })
    await expect(failure('/forbidden')).resolves.toMatchObject({ code: 'fetch_refused', retry: false })
    await expect(failure('/broken')).resolves.toMatchObject({ code: 'fetch_refused', retry: true })
    await expect(failure('/busy')).resolves.toMatchObject({ code: 'fetch_refused', retry: true })
  })

  it('gives up on a server that does not answer in time, and on one that is not there', async () => {
    await expect(failure('/slow', { timeoutMs: 150 })).resolves.toMatchObject({
      code: 'fetch_unreachable',
      retry: true
    })
    await expect(failure('http://127.0.0.1:1/image.png')).resolves.toMatchObject({
      code: 'fetch_unreachable',
      retry: true
    })
  })
})
