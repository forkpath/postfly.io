/*
 * Hero 场景的运动轨迹（纯函数，不依赖 three.js，便于单测）。
 * 坐标系以 Logo 的「隧道」圆孔为原点，+z 指向观众：
 * - 细流：素材从远处的几个来源沿二次贝塞尔曲线汇向圆孔，越靠近越收拢；
 * - 飞瀑：穿过圆孔后向前扇形散开，并按抛物线下落。
 */
export type Vec3 = [number, number, number]

/* 圆孔里素材穿过的位置：略偏右，避开 Logo 圆孔左侧的圆点。 */
export const TUNNEL_EXIT: Vec3 = [0.22, 0, 0]

export const SOURCE_IDS = ['extension', 'share', 'camera', 'upload', 'tracked'] as const
export type SourceId = (typeof SOURCE_IDS)[number]

/* 每条细流的起点。 */
export const SOURCES: Record<SourceId, Vec3> = {
  tracked: [2.5, 2.4, -16],
  extension: [3.5, 6, -17],
  share: [7, 7.4, -18],
  camera: [10.5, 6, -17],
  upload: [13, 2.6, -16]
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/* 细流上 u∈[0,1] 处的位置；jitter 是该素材相对流心的固定偏移（单位圆内）。 */
export function inboundPoint(source: Vec3, u: number, jitter: readonly [number, number], out: Vec3): Vec3 {
  const inv = 1 - u
  // 控制点在圆孔正后方，保证素材几乎沿轴线穿过隧道。
  const cx = source[0] * 0.22 + TUNNEL_EXIT[0]
  const cy = source[1] * 0.22
  const cz = -5.5
  const spread = 0.55 * Math.pow(inv, 1.4)
  out[0] = inv * inv * source[0] + 2 * inv * u * cx + u * u * TUNNEL_EXIT[0] + jitter[0] * spread
  out[1] = inv * inv * source[1] + 2 * inv * u * cy + u * u * TUNNEL_EXIT[1] + jitter[1] * spread
  out[2] = inv * inv * source[2] + 2 * inv * u * cz + u * u * TUNNEL_EXIT[2]
  return out
}

/* 飞瀑上 v∈[0,1] 处的位置；fan 是该内容在扇面上的方向，x∈[-0.5,1]，y∈[-0.3,1]。 */
export function outboundPoint(fan: readonly [number, number], v: number, out: Vec3): Vec3 {
  out[0] = TUNNEL_EXIT[0] + fan[0] * Math.pow(v, 0.85) * 6
  out[1] = TUNNEL_EXIT[1] + fan[1] * v * 2.4 - 6.2 * v * v
  out[2] = TUNNEL_EXIT[2] + 0.4 + v * 7.2
  return out
}

/* 细流里素材的大小：出现时放大，进入隧道前收小。 */
export function inboundScale(u: number): number {
  return smoothstep(0, 0.1, u) * (1 - 0.55 * smoothstep(0.86, 1, u))
}

/* 飞瀑里内容的大小：冲出隧道后变大，落出画面前淡出。 */
export function outboundScale(v: number): number {
  return smoothstep(0, 0.12, v) * (0.45 + 0.6 * v) * (1 - smoothstep(0.88, 1, v))
}

/* 「开闸」强度向目标值平滑靠拢，返回新的强度（0 静流，1 全开）。 */
export function approach(current: number, target: number, dt: number, rate = 4): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt))
}

/* 可复现的伪随机数，保证每次加载的画面一致。 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
