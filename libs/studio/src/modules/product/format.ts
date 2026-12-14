import type { Asset } from '@libs/asset-contract'

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), UNITS.length - 1)
  const value = bytes / 1024 ** exponent
  return `${value >= 100 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${UNITS[exponent]}`
}

/** 00:48、02:14、1:05:09 */
export function formatDuration(durationMs: number): string {
  const total = Math.round(durationMs / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const tail = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  return hours > 0 ? `${hours}:${tail}` : tail
}

/** 卡片第二行：类型之后的补充信息（分辨率、时长或大小）。 */
export function assetMeta(asset: Pick<Asset, 'type' | 'width' | 'height' | 'durationMs' | 'sizeBytes'>): string {
  if (asset.type === 'audio' && asset.durationMs !== null) return formatDuration(asset.durationMs)
  if (asset.width !== null && asset.height !== null) return `${asset.width}×${asset.height}`
  return formatBytes(asset.sizeBytes)
}
