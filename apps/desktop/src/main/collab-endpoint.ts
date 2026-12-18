/** IPC channel the interface uses to ask where realtime document editing connects. */
export const COLLAB_ENDPOINT_CHANNEL = 'collab:endpoint'

/**
 * The interface is served from `app://postfly`, and a custom protocol cannot carry WebSockets, so
 * document editing connects straight to the server. The address comes from the same server address
 * the main process forwards `/api` to; it is never baked into the shared interface code.
 */
export function collabEndpointOf(apiEndpoint: string): string {
  const url = new URL('/collab', apiEndpoint)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}
