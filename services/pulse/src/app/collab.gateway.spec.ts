import { EventEmitter } from 'node:events'
import type { CollabServer } from '@libs/server-collab'
import type { IncomingMessage } from 'node:http'
import type { WebSocket } from 'ws'

import { describe, expect, it, vi } from 'vitest'

import { CollabGateway } from './collab.gateway'

class FakeSocket extends EventEmitter {
  readyState = 1
  close = vi.fn()
  send = vi.fn()
}

function setup() {
  const connection = { handleMessage: vi.fn(), handleClose: vi.fn(), touch: vi.fn() }
  const handleConnection = vi.fn().mockReturnValue(connection)
  const stop = vi.fn().mockResolvedValue(undefined)
  const collab = { hocuspocus: { handleConnection }, stop } as unknown as CollabServer
  return { gateway: new CollabGateway(collab), connection, handleConnection, stop }
}

function accept(gateway: CollabGateway, request: Partial<IncomingMessage> = {}) {
  const socket = new FakeSocket()
  gateway.handleConnection(
    socket as unknown as WebSocket,
    {
      url: '/collab?x=1',
      headers: { host: 'pulse.test', origin: 'app://postfly', 'set-cookie': ['a=1'] },
      ...request
    } as IncomingMessage
  )
  return socket
}

describe('@m1.2 CollabGateway', () => {
  it('P-2.4 hands the socket and its request to the collaboration server', () => {
    const { gateway, handleConnection } = setup()
    const socket = accept(gateway)
    const [given, request] = handleConnection.mock.calls[0] as [unknown, Request]
    expect(given).toBe(socket)
    expect(request.url).toBe('http://pulse.test/collab?x=1')
    expect(request.headers.get('origin')).toBe('app://postfly')
  })

  it('P-2.4 forwards messages in every shape ws delivers them, pongs and the close', () => {
    const { gateway, connection } = setup()
    const socket = accept(gateway, { url: undefined, headers: {} })
    socket.emit('message', Buffer.from([1, 2]))
    socket.emit('message', [Buffer.from([3]), Buffer.from([4])])
    socket.emit('message', new Uint8Array([5, 6]).buffer)
    expect(connection.handleMessage.mock.calls.map(([bytes]) => [...(bytes as Uint8Array)])).toEqual([
      [1, 2],
      [3, 4],
      [5, 6]
    ])
    socket.emit('pong')
    expect(connection.touch).toHaveBeenCalledOnce()
    socket.emit('error', new Error('reset'))
    socket.emit('close', 1001, Buffer.from('going away'))
    expect(connection.handleClose).toHaveBeenCalledWith({ code: 1001, reason: 'going away' })
  })

  it('P-2.4 refuses new connections while draining and after shutdown', async () => {
    const { gateway, handleConnection, stop } = setup()
    gateway.beginDrain()
    expect(accept(gateway).close).toHaveBeenCalledWith(1012, 'service draining')
    gateway.resumeTraffic()
    accept(gateway)
    expect(handleConnection).toHaveBeenCalledOnce()

    await gateway.onApplicationShutdown()
    expect(stop).toHaveBeenCalledOnce()
    expect(accept(gateway).close).toHaveBeenCalledWith(1012, 'service draining')
  })

  it('P-2.4 closes the socket when the collaboration server cannot take it', () => {
    const { gateway, handleConnection } = setup()
    handleConnection.mockImplementationOnce(() => {
      throw new Error('boom')
    })
    expect(accept(gateway).close).toHaveBeenCalledWith(1011, 'connection failed')
    handleConnection.mockImplementationOnce(() => {
      throw 'not an error'
    })
    expect(accept(gateway).close).toHaveBeenCalledWith(1011, 'connection failed')
  })
})
