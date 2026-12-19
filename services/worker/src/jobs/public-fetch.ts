import { lookup as dnsLookup } from 'node:dns'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP } from 'node:net'
import type { LookupFunction } from 'node:net'

/**
 * Why a download from the web was not completed. `retry` tells whether another attempt can help:
 * a refused address or a file that is not an image stays that way, a timeout may not.
 */
export class PublicFetchError extends Error {
  constructor(
    readonly code:
      | 'fetch_blocked'
      | 'fetch_not_image'
      | 'fetch_too_large'
      | 'fetch_refused'
      | 'fetch_redirects'
      | 'fetch_unreachable',
    message: string,
    readonly retry: boolean
  ) {
    super(message)
    this.name = 'PublicFetchError'
  }
}

/** Addresses that are not the public internet: this host, private networks, link-local (cloud metadata), reserved ranges. */
const NOT_PUBLIC = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4]
] as const) {
  NOT_PUBLIC.addSubnet(network, prefix, 'ipv4')
}
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  // NAT64 and 6to4 carry an IPv4 address inside them; refuse them rather than unpack them.
  ['64:ff9b::', 96],
  ['2002::', 16],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8]
] as const) {
  NOT_PUBLIC.addSubnet(network, prefix, 'ipv6')
}

const MAPPED_IPV4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i

/** True for an address on the public internet. Anything that is not a plain IP address is refused. */
export function isPublicAddress(address: string): boolean {
  const mapped = MAPPED_IPV4.exec(address)
  if (mapped?.[1]) return isPublicAddress(mapped[1])
  const family = isIP(address)
  if (family === 4) return !NOT_PUBLIC.check(address, 'ipv4')
  // An IPv4-mapped address written in hex (::ffff:7f00:1) is not matched above; refuse the whole range.
  if (family === 6) return !/^::ffff:/i.test(address) && !NOT_PUBLIC.check(address, 'ipv6')
  return false
}

export interface PublicFetchOptions {
  readonly maxBytes: number
  readonly timeoutMs: number
  readonly maxRedirects?: number
  /** Sent as Referer: some sites only serve their images to their own pages. */
  readonly referer?: string | null
  /** Sent as Accept. Defaults to preferring images. */
  readonly accept?: string
  /** Says whether a content type is acceptable. */
  readonly accepts: (contentType: string) => boolean
  /** Which addresses may be connected to. Tests point this at a local server; production never passes it. */
  readonly allowAddress?: (address: string) => boolean
}

export interface PublicFetchResult {
  readonly bytes: Buffer
  readonly contentType: string
  /** The character set the server named for a text answer, lower case; absent when it named none. */
  readonly charset?: string | null
  /** The address that answered, after redirects. */
  readonly url: string
}

const USER_AGENT = 'Mozilla/5.0 (compatible; Postfly/1.0; +https://postfly.io)'

/**
 * A DNS lookup that only hands back addresses that may be connected to. The socket connects to
 * the very address checked here, so a name cannot answer "public" now and "private" a moment later.
 */
function guardedLookup(allow: (address: string) => boolean): LookupFunction {
  return (hostname, options, callback) => {
    dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return callback(error, '', 0)
      const refused = addresses.find(entry => !allow(entry.address))
      const [first] = addresses
      if (refused || !first) {
        return callback(
          new PublicFetchError('fetch_blocked', `${hostname} does not resolve to a public address`, false),
          '',
          0
        )
      }
      if (options.all) return (callback as unknown as (e: null, a: typeof addresses) => void)(null, addresses)
      callback(null, first.address, first.family)
    })
  }
}

interface Hop {
  readonly status: number
  readonly location: string | null
  readonly contentType: string
  readonly charset: string | null
  readonly bytes: Buffer
}

function requestOnce(url: URL, options: PublicFetchOptions, deadline: number): Promise<Hop> {
  const allow = options.allowAddress ?? isPublicAddress
  // A literal address never goes through DNS, so it is checked here.
  const literal = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(literal) && !allow(literal)) {
    return Promise.reject(new PublicFetchError('fetch_blocked', 'The address is not on the public internet', false))
  }
  return new Promise<Hop>((resolve, reject) => {
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest
    const request = send(
      url,
      {
        method: 'GET',
        lookup: guardedLookup(allow),
        headers: {
          'user-agent': USER_AGENT,
          accept: options.accept ?? 'image/*,*/*;q=0.5',
          ...(options.referer ? { referer: options.referer } : {})
        }
      },
      response => {
        const status = response.statusCode ?? 0
        const location = response.headers.location ?? null
        const header = response.headers['content-type'] ?? ''
        const contentType = header.split(';')[0]?.trim().toLowerCase() ?? ''
        const charset = /;\s*charset\s*=\s*"?([^";\s]+)/i.exec(header)?.[1]?.toLowerCase() ?? null
        if (status !== 200) {
          response.resume()
          return resolve({ status, location, contentType, charset, bytes: Buffer.alloc(0) })
        }
        const fail = (error: PublicFetchError) => {
          request.destroy()
          reject(error)
        }
        if (!options.accepts(contentType)) {
          return fail(new PublicFetchError('fetch_not_image', `The address served ${contentType || 'no type'}`, false))
        }
        const tooLarge = () =>
          new PublicFetchError('fetch_too_large', `The file is larger than ${options.maxBytes} bytes`, false)
        if (Number(response.headers['content-length'] ?? 0) > options.maxBytes) return fail(tooLarge())
        const chunks: Buffer[] = []
        let size = 0
        response.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > options.maxBytes) return fail(tooLarge())
          chunks.push(chunk)
        })
        response.on('end', () => resolve({ status, location, contentType, charset, bytes: Buffer.concat(chunks) }))
        response.on('error', error => reject(unreachable(error)))
      }
    )
    request.setTimeout(Math.max(1, deadline - Date.now()), () => {
      request.destroy(new PublicFetchError('fetch_unreachable', 'The address took too long to answer', true))
    })
    request.on('error', error => reject(error instanceof PublicFetchError ? error : unreachable(error)))
    request.end()
  })
}

function unreachable(error: unknown): PublicFetchError {
  return new PublicFetchError(
    'fetch_unreachable',
    `The address could not be reached: ${error instanceof Error ? error.message : String(error)}`,
    true
  )
}

/**
 * Downloads a file from the public web on a person's behalf. The address comes from a client, so
 * nothing about it is trusted: only http and https, only public addresses (checked on every
 * redirect and at connection time), a size cap that holds even when the server lies about the
 * length, a time limit for the whole exchange, and no credentials of ours on the request.
 */
export async function fetchPublic(address: string, options: PublicFetchOptions): Promise<PublicFetchResult> {
  const deadline = Date.now() + options.timeoutMs
  let url = parse(address, null)
  for (let hop = 0; hop <= (options.maxRedirects ?? 3); hop++) {
    const answer = await requestOnce(url, options, deadline)
    if (answer.status === 200) {
      return { bytes: answer.bytes, contentType: answer.contentType, charset: answer.charset, url: url.href }
    }
    if (answer.status >= 300 && answer.status < 400 && answer.location) {
      url = parse(answer.location, url)
      continue
    }
    // The site may recover from a server error or lift a rate limit; a 404 or 403 is its answer.
    const retry = answer.status >= 500 || answer.status === 429 || answer.status === 408
    throw new PublicFetchError('fetch_refused', `The address answered HTTP ${answer.status}`, retry)
  }
  throw new PublicFetchError('fetch_redirects', 'The address redirected too many times', false)
}

function parse(address: string, base: URL | null): URL {
  let url: URL
  try {
    url = base ? new URL(address, base) : new URL(address)
  } catch {
    throw new PublicFetchError('fetch_blocked', 'The address is not a valid URL', false)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new PublicFetchError('fetch_blocked', 'Only http and https addresses can be fetched', false)
  }
  if (url.username || url.password) {
    throw new PublicFetchError('fetch_blocked', 'Addresses with credentials are not fetched', false)
  }
  return url
}
