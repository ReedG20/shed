import type { Hand } from "./types.ts"

type Raw = { start: number; end: number; pitch: number }
type State = {
  left: number
  right: number
  lastLeft: number
  lastRight: number
  cost: number
  split: number
  from?: State
}

const SPAN = 14 // a ninth; tenths are possible but cost something
const spread = (p: number[]) => (p.length ? p[p.length - 1] - p[0] : 0)
const middle = (p: number[]) => p.reduce((a, b) => a + b, 0) / p.length

/** Notes struck together, allowing for a rolled chord. */
export function clusters<T extends Raw>(notes: T[], gap = 0.045): T[][] {
  const result: T[][] = []
  for (const note of [...notes].sort((a, b) => a.start - b.start)) {
    const last = result.at(-1)
    if (
      last &&
      note.start - last.at(-1)!.start < gap &&
      note.start - last[0].start < 0.12
    )
      last.push(note)
    else result.push([note])
  }
  return result.map((c) => c.sort((a, b) => a.pitch - b.pitch))
}

/**
 * Decide which hand plays each note. Models only hear pitches, so search for
 * the split of every chord that keeps both hands within reach and moving as
 * little as possible.
 */
export function splitHands<T extends Raw>(notes: T[]): (T & { hand: Hand })[] {
  const groups = clusters(notes)
  let beam: State[] = [
    { left: 48, right: 69, lastLeft: -9, lastRight: -9, cost: 0, split: 0 },
  ]
  for (const group of groups) {
    const pitches = group.map((n) => n.pitch)
    const at = group[0].start
    const next: State[] = []
    for (const state of beam)
      for (let split = 0; split <= pitches.length; split++) {
        const low = pitches.slice(0, split)
        const high = pitches.slice(split)
        let cost = state.cost
        for (const side of [low, high]) {
          const over = spread(side) - SPAN
          if (over > 0) cost += 4 + over * 3
          if (side.length > 5) cost += 20
        }
        let { left, right, lastLeft, lastRight } = state
        // A hand has time to move during a rest, so old positions count less.
        const travel = (from: number, to: number, last: number) =>
          Math.min(Math.abs(to - from), 24) *
          0.16 *
          Math.exp(-(at - last) / 2.5)
        if (low.length) {
          const m = middle(low)
          cost += travel(left, m, lastLeft) + Math.max(0, m - 60) * 0.22
          left = m
          lastLeft = at
        }
        if (high.length) {
          const m = middle(high)
          cost += travel(right, m, lastRight) + Math.max(0, 58 - m) * 0.22
          right = m
          lastRight = at
        }
        // Hands rarely cross in this music.
        if (left > right - 2) cost += 2 + (left - right + 2) * 0.4
        next.push({
          left,
          right,
          lastLeft,
          lastRight,
          cost,
          split,
          from: state,
        })
      }
    next.sort((a, b) => a.cost - b.cost)
    beam = next.slice(0, 48)
  }
  const splits: number[] = []
  for (let s: State | undefined = beam[0]; s?.from; s = s.from)
    splits.unshift(s.split)
  return groups
    .flatMap((group, i) =>
      group.map((note, k) => ({
        ...note,
        hand: (k < splits[i] ? "L" : "R") as Hand,
      }))
    )
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch)
}
