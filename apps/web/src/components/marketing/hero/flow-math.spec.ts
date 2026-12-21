import type { Vec3 } from './flow-math'

import { describe, expect, it } from 'vitest'

import {
  approach,
  inboundPoint,
  inboundScale,
  mulberry32,
  outboundPoint,
  outboundScale,
  SOURCE_IDS,
  SOURCES,
  TUNNEL_EXIT
} from './flow-math'

const point = (): Vec3 => [0, 0, 0]

describe('hero flow', () => {
  it.each(SOURCE_IDS)('the %s stream starts at its source and ends in the tunnel', id => {
    expect(inboundPoint(SOURCES[id], 0, [0, 0], point())).toEqual(SOURCES[id])
    const end = inboundPoint(SOURCES[id], 1, [1, 1], point())
    end.forEach((value, axis) => expect(value).toBeCloseTo(TUNNEL_EXIT[axis] ?? 0, 6))
  })

  it('streams tighten as they approach the tunnel', () => {
    const spread = (u: number) => {
      const centre = inboundPoint(SOURCES.share, u, [0, 0], point())
      const edge = inboundPoint(SOURCES.share, u, [1, 0], point())
      return Math.abs(edge[0] - centre[0])
    }
    expect(spread(0.1)).toBeGreaterThan(spread(0.5))
    expect(spread(0.5)).toBeGreaterThan(spread(0.9))
    expect(spread(1)).toBe(0)
  })

  it('streams always move toward the viewer', () => {
    let previous = -Infinity
    for (let step = 0; step <= 20; step += 1) {
      const z = inboundPoint(SOURCES.extension, step / 20, [0, 0], point())[2]
      expect(z).toBeGreaterThan(previous)
      previous = z
    }
  })

  it('the fall leaves the tunnel, fans out sideways and drops', () => {
    const left = outboundPoint([-0.5, 0.5], 1, point())
    const right = outboundPoint([1, 0.5], 1, point())
    const start = outboundPoint([1, 0.5], 0, point())
    expect(start[0]).toBeCloseTo(TUNNEL_EXIT[0])
    expect(start[2]).toBeGreaterThan(TUNNEL_EXIT[2])
    expect(right[0] - left[0]).toBeGreaterThan(8)
    expect(right[1]).toBeLessThan(start[1] - 3)
    expect(right[2]).toBeGreaterThan(start[2] + 6)
  })

  it('cards fade in and out at both ends so the loop has no pop', () => {
    expect(inboundScale(0)).toBe(0)
    expect(inboundScale(0.5)).toBe(1)
    expect(inboundScale(1)).toBeCloseTo(0.45)
    expect(outboundScale(0)).toBe(0)
    expect(outboundScale(1)).toBe(0)
    expect(outboundScale(0.6)).toBeGreaterThan(outboundScale(0.2))
  })

  it('the surge eases toward its target without overshooting', () => {
    let value = 0
    for (let frame = 0; frame < 120; frame += 1) {
      const next = approach(value, 1, 1 / 60)
      expect(next).toBeGreaterThan(value)
      expect(next).toBeLessThanOrEqual(1)
      value = next
    }
    expect(value).toBeGreaterThan(0.99)
  })

  it('the random layout is the same on every load', () => {
    const first = mulberry32(42)
    const second = mulberry32(42)
    const values = Array.from({ length: 5 }, () => first())
    expect(values).toEqual(Array.from({ length: 5 }, () => second()))
    expect(values.every(value => value >= 0 && value < 1)).toBe(true)
    expect(new Set(values).size).toBe(5)
  })
})
