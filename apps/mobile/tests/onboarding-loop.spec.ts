import type { Motion } from '~/modules/onboarding/loop'

import { ease, frame, LOOPS, PUBLISH_MOTION, SAVE_MOTION, shifted } from '~/modules/onboarding/loop'
import { ONBOARDING_BREATH, ONBOARDING_DURATION, ONBOARDING_PAGES, ONBOARDING_REST } from '~/modules/onboarding/pages'

const tracks = (motion: Motion) =>
  [motion.x, motion.y, motion.dx, motion.rotate, motion.scale, motion.opacity].filter(track => track !== undefined)
const pieces = Object.entries(LOOPS).flatMap(([page, motions]) => motions.map(motion => ({ page, motion })))
const STEP = 1 / 240
function the<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('missing piece')
  return value
}
const firstDrop = (set: number) => the(the(SAVE_MOTION.drops[set])[0])

describe('welcome animations loop without a seam (D-063)', () => {
  it('has a loop for every page', () => {
    expect(Object.keys(LOOPS).sort()).toEqual([...ONBOARDING_PAGES].sort())
    expect(pieces.length).toBeGreaterThan(20)
  })

  it('ends every loop on the picture it started with', () => {
    for (const { page, motion } of pieces) {
      const first = frame(motion, 0)
      const last = frame(motion, 1)
      // A piece nobody can see may be anywhere; a visible one must be exactly where it began.
      expect({ page, opacity: last.opacity }).toEqual({ page, opacity: first.opacity })
      if (first.opacity > 0 && first.scale > 0) expect({ page, ...last }).toEqual({ page, ...first })
    }
  })

  it('never jumps: between any two neighbouring moments a visible piece moves only a little', () => {
    for (const { page, motion } of pieces) {
      for (let step = 0; step < 240; step++) {
        const before = frame(motion, step * STEP)
        const after = frame(motion, (step + 1) * STEP)
        // A cut would change opacity by 1 in one step; the quickest pop here takes about 140 ms.
        const fade = Math.abs(after.opacity - before.opacity) < 0.3
        expect({ page, step, fade }).toEqual({ page, step, fade: true })
        if (before.opacity > 0.05 && after.opacity > 0.05) {
          const moved = Math.hypot(after.x - before.x, after.y - before.y)
          expect({ page, step, smooth: moved < 6 }).toEqual({ page, step, smooth: true })
        }
      }
    }
  })

  it('writes every track over the whole loop, in order', () => {
    for (const { motion } of pieces) {
      for (const track of tracks(motion)) {
        expect(track.at).toHaveLength(track.to.length)
        expect(track.at[0]).toBe(0)
        expect(track.at[track.at.length - 1]).toBe(1)
        expect([...track.at].sort((a, b) => a - b)).toEqual([...track.at])
      }
    }
  })

  it('starts and stops every movement gently', () => {
    expect(ease(0)).toBe(0)
    expect(ease(0.5)).toBeCloseTo(0.5)
    expect(ease(1)).toBe(1)
    expect(ease(0.1)).toBeLessThan(0.05)
    expect(ease(0.9)).toBeGreaterThan(0.95)
  })

  it('keeps a shifted clock inside the loop', () => {
    expect(shifted(0.2, 0.5)).toBeCloseTo(0.7)
    expect(shifted(0.9, 1 / 3)).toBeCloseTo(0.9 - 1 / 3)
    expect(shifted(0.25)).toBe(0.25)
  })

  it('save: new things are already falling while the previous ones sink', () => {
    // At 70% the first set is sinking (fading) and the second set is on its way down (appearing).
    const sinking = frame(firstDrop(0), 0.7)
    const falling = frame(firstDrop(1), 0.7)
    expect(sinking.opacity).toBeGreaterThan(0)
    expect(sinking.opacity).toBeLessThan(1)
    expect(falling.opacity).toBeGreaterThan(0)
    expect(falling.y).toBeLessThan(frame(firstDrop(1), 0.9).y)
  })

  it('publish: one channel is lit at a time and the light is handed on, never all lit or all dark', () => {
    for (let step = 0; step <= 240; step++) {
      const lit = PUBLISH_MOTION.map(({ channel }) => frame(channel, step * STEP).opacity)
      expect(Math.max(...lit)).toBeGreaterThan(0.45)
      expect(lit.filter(value => value > 0.99).length).toBeLessThanOrEqual(1)
    }
  })

  it('runs each loop for 2.4 to 3.2 seconds, the brand rings slower, and rests on a full picture', () => {
    for (const page of ['save', 'organize', 'create', 'publish'] as const) {
      expect(ONBOARDING_DURATION[page]).toBeGreaterThanOrEqual(2400)
      expect(ONBOARDING_DURATION[page]).toBeLessThanOrEqual(3200)
      expect(ONBOARDING_REST[page]).toBeGreaterThan(0)
      expect(ONBOARDING_REST[page]).toBeLessThan(1)
    }
    expect(ONBOARDING_BREATH).toBe(4000)
    // Standing still, the save page shows things on the tray with the tick.
    expect(frame(firstDrop(0), ONBOARDING_REST.save).opacity).toBe(1)
    expect(frame(the(SAVE_MOTION.ticks[0]), ONBOARDING_REST.save).opacity).toBe(1)
  })
})
