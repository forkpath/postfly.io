import { performance } from 'node:perf_hooks'

import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider'
import * as Y from 'yjs'

export interface CollabLoadOptions {
  /** Collaboration endpoints; connection n uses endpoint n modulo their number. */
  urls: string[]
  documentName: string
  token: (connection: number) => string
  connections: number
  /** How many edits each connection makes. */
  rounds: number
  /** The pause between two edits of one connection; connections start spread over one pause. */
  intervalMs: number
  /** How long to wait for the last edits to reach everyone before giving up on them. */
  settleMs?: number
}

export interface CollabLoadResult {
  /** One sample per edit and receiver: from the local edit to the moment the other connection has it. */
  samples: number
  /** Edits that some connection had not received when the run ended. */
  missing: number
  p50: number
  p95: number
  p99: number
  max: number
  /** True when every connection ended with exactly the same text, holding everything that was typed. */
  converged: boolean
}

const FIELD = 'load'
const MARK = /\[(\d+):(\d+)\]/g

function percentile(sorted: number[], share: number): number {
  if (sorted.length === 0) return Number.NaN
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)] as number
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Has several connections type into one document at the same time and measures how long each edit
 * takes to show up on every other connection. Each edit is a short marked piece of text put at a
 * random place, so edits interleave the way typing in one paragraph does.
 */
export async function runCollabLoad(options: CollabLoadOptions): Promise<CollabLoadResult> {
  const { connections, rounds, intervalMs } = options
  const sentAt = new Map<string, number>()
  const latencies: number[] = []
  let received = 0
  let typed = 0
  const clients = Array.from({ length: connections }, (_, index) => {
    const doc = new Y.Doc()
    const provider = new HocuspocusProvider({
      websocketProvider: new HocuspocusProviderWebsocket({
        url: options.urls[index % options.urls.length] as string,
        WebSocketPolyfill: WebSocket
      }),
      name: options.documentName,
      document: doc,
      token: options.token(index)
    })
    doc.getText(FIELD).observe((event, transaction) => {
      if (transaction.local) return
      const now = performance.now()
      for (const change of event.delta) {
        if (typeof change.insert !== 'string') continue
        for (const match of change.insert.matchAll(MARK)) {
          const sent = sentAt.get(`${match[1]}:${match[2]}`)
          if (sent === undefined) continue
          latencies.push(now - sent)
          received++
        }
      }
    })
    provider.attach()
    return { doc, provider }
  })

  try {
    await Promise.all(
      clients.map(
        client =>
          new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('A connection did not sync in time')), 15_000)
            const done = () => {
              clearTimeout(timer)
              resolve()
            }
            if (client.provider.isSynced) done()
            else client.provider.on('synced', done)
          })
      )
    )

    await Promise.all(
      clients.map(async (client, index) => {
        await sleep((intervalMs * index) / connections)
        for (let round = 0; round < rounds; round++) {
          const text = client.doc.getText(FIELD)
          const at = Math.floor(Math.random() * (text.length + 1))
          // The clock starts just before the edit, so encoding and sending count as latency.
          sentAt.set(`${index}:${round}`, performance.now())
          const piece = `[${index}:${round}]`
          typed += piece.length
          text.insert(at, piece)
          await sleep(intervalMs)
        }
      })
    )

    const expected = connections * rounds * (connections - 1)
    const deadline = performance.now() + (options.settleMs ?? 5000)
    while (received < expected && performance.now() < deadline) await sleep(20)

    const sorted = [...latencies].sort((a, b) => a - b)
    const texts = clients.map(client => client.doc.getText(FIELD).toString())
    return {
      samples: sorted.length,
      missing: expected - received,
      p50: percentile(sorted, 0.5),
      p95: percentile(sorted, 0.95),
      p99: percentile(sorted, 0.99),
      max: sorted[sorted.length - 1] ?? Number.NaN,
      // Edits land inside each other, so the text is compared whole and by length, not mark by mark.
      converged: texts.every(text => text === texts[0]) && texts[0]?.length === typed
    }
  } finally {
    for (const client of clients) {
      client.provider.destroy()
      client.provider.configuration.websocketProvider.destroy()
    }
  }
}
