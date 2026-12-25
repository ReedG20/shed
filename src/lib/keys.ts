const BLACK = [1, 3, 6, 8, 10]
export const isBlack = (pitch: number) =>
  BLACK.includes(((pitch % 12) + 12) % 12)
/** Count of white keys strictly below a pitch, from MIDI 0. */
const WHITES = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6]
const whites = (pitch: number) =>
  Math.floor(pitch / 12) * 7 + WHITES[((pitch % 12) + 12) % 12]

export type Keys = {
  low: number
  high: number
  at: (pitch: number) => { x: number; width: number; black: boolean }
}

/** Real piano spacing: even white keys, with black keys over the cracks. */
export function layout(low: number, high: number, width: number): Keys {
  if (isBlack(low)) low--
  if (isBlack(high)) high++
  const first = whites(low)
  const white = width / (whites(high) - first + 1)
  return {
    low,
    high,
    at(pitch) {
      const x = (whites(pitch) - first) * white
      const black = isBlack(pitch)
      return black
        ? { x: x - white * 0.31, width: white * 0.62, black }
        : { x, width: white, black }
    },
  }
}

/** A comfortable range around the notes, never narrower than three octaves. */
export function span(pitches: number[], least = 36): [number, number] {
  if (!pitches.length) return [48, 84]
  let low = Math.min(...pitches) - 2
  let high = Math.max(...pitches) + 2
  while (high - low < least) {
    low--
    high++
  }
  return [Math.max(21, low), Math.min(108, high)]
}
