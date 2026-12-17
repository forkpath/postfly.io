import type { CollabServer } from '@libs/server-collab'
import type { IncomingMessage } from 'node:http'
import type { RawData, WebSocket } from 'ws'

import { Inject, Logger, OnApplicationShutdown } from '@nestjs/common'
import { WebSocketGateway } from '@nestjs/websockets'

export const COLLAB_SERVER = Symbol('COLLAB_SERVER')

/** One document update can carry a pasted article; anything larger is not a document edit. */
const MAX_COLLAB_PAYLOAD_BYTES = 8 * 1024 * 1024

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data))
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

/**
 * Hands WebSocket connections on /collab to the collaboration server. Access is decided there, per
 * document, from the short-lived token the client sends as its first message; cookies play no part,
 * which is what lets the desktop app connect straight to the server.
 */
@WebSocketGateway({ path: '/collab', maxPayload: MAX_COLLAB_PAYLOAD_BYTES })
export class CollabGateway implements OnApplicationShutdown {
  private readonly logger = new Logger(CollabGateway.name)
  private draining = false

  constructor(@Inject(COLLAB_SERVER) private readonly collab: CollabServer) {}

  handleConnection(client: WebSocket, request: IncomingMessage) {
    if (this.draining) {
      client.close(1012, 'service draining')
      return
    }
    try {
      const headers = new Headers()
      for (const [name, value] of Object.entries(request.headers)) {
        if (typeof value === 'string') headers.set(name, value)
      }
      const url = new URL(request.url || '/collab', `http://${request.headers.host || 'localhost'}`)
      const connection = this.collab.hocuspocus.handleConnection(client, new Request(url, { headers }))
      client.on('message', data => connection.handleMessage(toBytes(data)))
      client.on('pong', () => connection.touch())
      client.on('close', (code, reason) =>
        connection.handleClose({ code, reason: reason.toString() } as unknown as CloseEvent)
      )
      client.on('error', error => this.logger.warn(`Collaboration socket failed: ${error.message}`))
    } catch (error) {
      this.logger.warn(`Collaboration connection refused: ${error instanceof Error ? error.message : String(error)}`)
      client.close(1011, 'connection failed')
    }
  }

  /** Stops taking new connections before a deploy; open sessions continue until shutdown. */
  beginDrain() {
    this.draining = true
  }

  resumeTraffic() {
    this.draining = false
  }

  async onApplicationShutdown() {
    this.draining = true
    await this.collab.stop()
  }
}
