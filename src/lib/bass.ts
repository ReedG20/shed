import type { Grid } from "./score.ts"
import { chordAt, chordPitches } from "./theory.ts"
import type { Chord } from "./types.ts"

export type BassNote = {
  pitch: number
  /** Seconds in the recording. */
  time: number
  length: number
  velocity: number
}

// The register a walking bass lives in: roughly G1 up to D3.
const LOW = 31
const HIGH = 50

/** Put a pitch class in the bass register, as near the last note as it fits. */
function place(pc: number, near: number) {
  pc = ((pc % 12) + 12) % 12
  let best: number | undefined
  for (let p = pc; p <= HIGH; p += 12)
    if (p >= LOW && (best === undefined || Math.abs(p - near) < Math.abs(best - near)))
      best = p
  if (best !== undefined) return best
  // Nothing inside the register: fold the pitch class into it.
  let p = pc
  while (p < LOW) p += 12
  while (p > HIGH) p -= 12
  return p
}

/**
 * A plain quarter-note walking bass over the chord changes: the root (or slash
 * note) when a chord arrives, an approach note into the next chord, and the
 * nearest chord tone in between — so it steps rather than leaps.
 *
 * One note per beat of the grid, only where a chord is playing. Pitches are in
 * concert pitch; transpose at the call site to match a transposed take.
 */
export function walkingBass(
  chords: Chord[] | undefined,
  grid: Grid | undefined
): BassNote[] {
  if (!chords?.length || !grid?.tracked) return []
  const { beats } = grid
  const out: BassNote[] = []
  let prev = (LOW + HIGH) / 2
  let prev2 = prev
  for (let i = 0; i < beats.length - 1; i++) {
    const time = beats[i]
    const next = beats[i + 1]
    const here = chordAt(chords, time)
    if (!here) continue
    const info = chordPitches(here.symbol)
    if (!info) continue
    const before = chordAt(chords, beats[i - 1] ?? -1)
    const ahead = chordAt(chords, next)
    const starting = before?.symbol !== here.symbol
    const changing = !!ahead && ahead.symbol !== here.symbol

    let pc: number
    if (starting) {
      pc = info.bass
    } else if (changing) {
      const target = chordPitches(ahead.symbol)?.bass ?? info.root
      // A chromatic step into the next root, from whichever side is closer.
      pc = [target + 1, target - 1].reduce((a, b) =>
        Math.abs(place(b, prev) - prev) < Math.abs(place(a, prev) - prev) ? b : a
      )
    } else {
      // A nearby chord tone, avoiding the last note (and the one before, so a
      // held chord walks through its tones instead of rocking between two).
      const cost = (p: number) =>
        Math.abs(p - prev) + (p === prev ? 6 : 0) + (p === prev2 ? 3 : 0)
      pc = info.tones.reduce((a, b) =>
        cost(place(b, prev)) < cost(place(a, prev)) ? b : a
      )
    }

    const pitch = place(pc, prev)
    out.push({
      pitch,
      time,
      length: (next - time) * 0.92,
      velocity: starting ? 86 : 74,
    })
    prev2 = prev
    prev = pitch
  }
  return out
}

export type HatBeat = { time: number; accent: boolean }

/**
 * A swing hi-hat to go under the bass: the foot "chick" on the backbeats
 * (2 and 4 in four), only where a chord is playing so it tracks the bass.
 */
export function swingHats(
  chords: Chord[] | undefined,
  grid: Grid | undefined
): HatBeat[] {
  if (!chords?.length || !grid?.tracked) return []
  const { beats, meter, origin } = grid
  const out: HatBeat[] = []
  for (let i = 0; i < beats.length - 1; i++) {
    const position = (((i - origin) % meter) + meter) % meter
    // Odd beats of the bar are the backbeats: 2 and 4 in four, 2 in three.
    if (position % 2 === 1 && chordAt(chords, beats[i]))
      out.push({ time: beats[i], accent: position === meter - 1 })
  }
  return out
}
