/**
 * Seamless loops for the welcome animations (D-063).
 *
 * A loop's clock runs from 0 to 1 at a steady pace and starts again. Every piece describes what it
 * does with keyframes over that clock, and the picture at 1 is the picture at 0, so the restart
 * cannot be seen. Nothing holds on a last frame and nothing is cut back to a first one.
 */

/** Keyframes: at clock position `at[i]` the value is `to[i]`. `at` starts at 0 and ends at 1. */
export interface Track {
  readonly at: readonly number[]
  readonly to: readonly number[]
}

/** What one piece does over a loop. A missing track means the neutral value throughout. */
export interface Motion {
  readonly x?: Track
  readonly y?: Track
  /** Added to `x`: lets a piece swing out sideways while `x` and `y` carry it along. */
  readonly dx?: Track
  readonly rotate?: Track
  readonly scale?: Track
  readonly opacity?: Track
  /** Shifts this piece's clock, as a part of the loop: 1/3 makes it run a third of a loop later. */
  readonly phase?: number
}

/** Slow out of a keyframe and slow into the next one, so no movement starts or stops abruptly. */
export const ease = (t: number) => {
  'worklet'
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/** The clock as one piece sees it, after its phase shift, kept within 0..1. */
export const shifted = (clock: number, phase = 0) => {
  'worklet'
  const moved = clock - phase
  return moved - Math.floor(moved)
}

/** The value of a track at a clock position. */
export const sample = (track: Track | undefined, clock: number, fallback: number) => {
  'worklet'
  if (!track) return fallback
  const { at, to } = track
  const last = at.length - 1
  if (clock <= (at[0] ?? 0)) return to[0] ?? fallback
  if (clock >= (at[last] ?? 1)) return to[last] ?? fallback
  let index = 0
  while (index < last - 1 && clock >= (at[index + 1] ?? 1)) index++
  const start = at[index] ?? 0
  const end = at[index + 1] ?? 1
  const from = to[index] ?? fallback
  const target = to[index + 1] ?? fallback
  if (end <= start) return target
  return from + (target - from) * ease((clock - start) / (end - start))
}

/** Everything about a piece at one clock position. */
export const frame = (motion: Motion, clock: number) => {
  'worklet'
  const at = shifted(clock, motion.phase)
  return {
    x: sample(motion.x, at, 0) + sample(motion.dx, at, 0),
    y: sample(motion.y, at, 0),
    rotate: sample(motion.rotate, at, 0),
    scale: sample(motion.scale, at, 1),
    opacity: sample(motion.opacity, at, 1)
  }
}

const still = (value: number): Track => ({ at: [0, 1], to: [value, value] })

/** Rises to 1, stays, and returns to 0: used for things that pop in and leave again. */
const pulse = (rise: number, risen: number, fall: number, fallen: number): Track => ({
  at: [0, rise, risen, fall, fallen, 1],
  to: [0, 0, 1, 1, 0, 0]
})

interface Place {
  readonly x: number
  readonly y: number
  readonly rotate?: number
}

// Save, a conveyor: three things drop onto the tray, a tick confirms them, they sink into the tray
// and fade. A second set runs half a loop behind, so new things are already falling as the first
// set sinks, and the tray never moves.
const SAVE_DROPS: ReadonlyArray<{ from: Place; to: Place }> = [
  { from: { x: 20, y: -46, rotate: -14 }, to: { x: 48, y: 64 } },
  { from: { x: 82, y: -62, rotate: 6 }, to: { x: 82, y: 54 } },
  { from: { x: 146, y: -42, rotate: 16 }, to: { x: 116, y: 64 } }
]
const SAVE_SINK = 46

const drop = ({ from, to }: { from: Place; to: Place }, index: number, phase: number): Motion => {
  const start = 0.02 + index * 0.06
  const landed = start + 0.3
  return {
    phase,
    x: { at: [0, start, landed, 1], to: [from.x, from.x, to.x, to.x] },
    y: { at: [0, start, landed, 0.6, 0.86, 1], to: [from.y, from.y, to.y, to.y, to.y + SAVE_SINK, to.y + SAVE_SINK] },
    rotate: { at: [0, start, landed, 1], to: [from.rotate ?? 0, from.rotate ?? 0, 0, 0] },
    opacity: pulse(start, start + 0.12, 0.62, 0.86)
  }
}

export const SAVE_SETS = [0, 0.5] as const
export const SAVE_MOTION = {
  drops: SAVE_SETS.map(phase => SAVE_DROPS.map((place, index) => drop(place, index, phase))),
  ticks: SAVE_SETS.map(
    (phase): Motion => ({
      phase,
      x: still(168),
      y: still(170),
      scale: pulse(0.44, 0.54, 0.62, 0.74),
      opacity: pulse(0.44, 0.5, 0.62, 0.74)
    })
  )
}

// Organize, a breath: scattered things settle into a grid, a tag appears on them, and they drift
// back out to where they started.
const ORGANIZE_TILES: ReadonlyArray<{ from: Place; to: Place }> = [
  { from: { x: 6, y: 44, rotate: -12 }, to: { x: 30, y: 30 } },
  { from: { x: 132, y: 6, rotate: 10 }, to: { x: 114, y: 30 } },
  { from: { x: 40, y: 134, rotate: 8 }, to: { x: 30, y: 114 } },
  { from: { x: 126, y: 122, rotate: -16 }, to: { x: 114, y: 114 } }
]
const breathe = (out: number, settled: number): Track => ({ at: [0, 0.4, 0.6, 1], to: [out, settled, settled, out] })

export const ORGANIZE_MOTION = {
  tiles: ORGANIZE_TILES.map(
    ({ from, to }): Motion => ({
      x: breathe(from.x, to.x),
      y: breathe(from.y, to.y),
      rotate: breathe(from.rotate ?? 0, 0)
    })
  ),
  tag: {
    x: still(150),
    y: still(184),
    scale: { at: [0, 0.36, 0.46, 0.58, 0.68, 1], to: [0.4, 0.4, 1, 1, 0.4, 0.4] },
    opacity: pulse(0.36, 0.44, 0.58, 0.68)
  } satisfies Motion
}

// Create, an orbit: the spark climbs the page's edge and each line it passes turns from grey to
// colour; it then swings round outside the page back to the bottom while the lines fade again.
export const CREATE_LINES = 5
export const CREATE_MOTION = {
  spark: {
    x: { at: [0, 0.55, 1], to: [150, 128, 150] },
    y: { at: [0, 0.55, 1], to: [160, -2, 160] },
    dx: { at: [0, 0.55, 0.78, 1], to: [0, 0, 34, 0] }
  } satisfies Motion,
  // The lowest line lights first, as the spark passes it, and the top one fades first.
  lines: Array.from({ length: CREATE_LINES }, (_, index): Motion => {
    const lit = 0.06 + (CREATE_LINES - 1 - index) * 0.1
    const fade = 0.6 + index * 0.07
    return { opacity: pulse(lit, lit + 0.1, fade, fade + 0.1) }
  })
}

// Publish, a chase: the three channels light one after another, each for a third of the loop and
// fading as the next lights, with two dots running ahead of the light from the centre.
export const PUBLISH_CHANNELS = 3
const TURN = 1 / PUBLISH_CHANNELS
export const PUBLISH_MOTION = Array.from({ length: PUBLISH_CHANNELS }, (_, index) => ({
  channel: { phase: index * TURN, opacity: pulse(0, 0.1, TURN, TURN + 0.1) } satisfies Motion,
  dots: [0.14, 0.08].map(
    (lead): Motion => ({
      phase: index * TURN - lead + 1,
      opacity: pulse(0, 0.06, TURN + lead - 0.04, TURN + lead + 0.04)
    })
  )
}))

/** The brand rings after the entrance: one slow breath per loop, 4% larger at its fullest. */
export const BRAND_BREATH: Track = { at: [0, 0.5, 1], to: [1, 1.04, 1] }

/** Every looping piece by page, for the test that proves each loop closes on itself. */
export const LOOPS: Record<string, readonly Motion[]> = {
  save: [...SAVE_MOTION.drops.flat(), ...SAVE_MOTION.ticks],
  organize: [...ORGANIZE_MOTION.tiles, ORGANIZE_MOTION.tag],
  create: [CREATE_MOTION.spark, ...CREATE_MOTION.lines],
  publish: PUBLISH_MOTION.flatMap(({ channel, dots }) => [channel, ...dots]),
  brand: [{ scale: BRAND_BREATH }]
}
