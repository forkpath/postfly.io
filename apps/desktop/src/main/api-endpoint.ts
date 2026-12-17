/**
 * 服务端地址在构建时编进主进程。只有测试包（DESKTOP_PROFILE=test）会在 package.json 里
 * 带上 `desktopTestApiEndpoint`，让端到端测试指向本机的服务端替身；
 * 这个覆盖只接受本机回环地址，正式包里出现别的值也不会生效。
 */
export function resolveApiEndpoint(baked: string, metadata: { desktopTestApiEndpoint?: unknown }): string {
  const override = metadata.desktopTestApiEndpoint
  if (typeof override !== 'string' || !override) return baked
  try {
    const url = new URL(override)
    if (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)) return url.origin
  } catch {
    // 无效的覆盖值按没有处理。
  }
  return baked
}
