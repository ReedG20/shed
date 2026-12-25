import type { Take } from "./types.ts"

const TICKS = 480
function variable(n: number) {
  const bytes = [n & 127]
  while ((n >>= 7)) bytes.unshift((n & 127) | 128)
  return bytes
}

/**
 * A standard MIDI file with one track per hand. Notes keep the timing of the
 * recording. `tempo` only sets where a DAW draws its bars.
 */
export function writeMidi(
  take: Pick<Take, "notes" | "pedals">,
  start: number,
  { tempo = 120, transpose = 0, name = "Shed" } = {}
): Uint8Array {
  const tick = (t: number) =>
    Math.max(0, Math.round((t - start) * (tempo / 60) * TICKS))
  const chunk = (id: string, data: number[]) => [
    ...new TextEncoder().encode(id),
    (data.length >>> 24) & 255,
    (data.length >>> 16) & 255,
    (data.length >>> 8) & 255,
    data.length & 255,
    ...data,
  ]
  const track = (events: [number, number[]][]) => {
    // Release before striking again when both fall on the same tick.
    events.sort((a, b) => a[0] - b[0] || (a[1][0] & 0xf0) - (b[1][0] & 0xf0))
    let at = 0
    const data = events.flatMap(([t, bytes]) => {
      const delta = variable(t - at)
      at = t
      return [...delta, ...bytes]
    })
    return chunk("MTrk", [...data, 0, 0xff, 0x2f, 0])
  }
  const text = (kind: number, value: string) => {
    const bytes = [...new TextEncoder().encode(value)]
    return [0xff, kind, ...variable(bytes.length), ...bytes]
  }
  const micros = Math.round(60e6 / tempo)
  const tracks = [
    track([
      [0, text(3, name)],
      [
        0,
        [
          0xff,
          0x51,
          3,
          (micros >> 16) & 255,
          (micros >> 8) & 255,
          micros & 255,
        ],
      ],
    ]),
    ...(["R", "L"] as const).map((hand, channel) =>
      track([
        [0, text(3, hand === "R" ? "Right hand" : "Left hand")],
        [0, [0xc0 | channel, 0]],
        ...take.notes
          .filter((n) => n.hand === hand)
          .flatMap((n): [number, number[]][] => {
            const on = tick(n.start)
            const pitch = Math.max(0, Math.min(127, n.pitch + transpose))
            return [
              [on, [0x90 | channel, pitch, n.velocity]],
              [Math.max(on + 1, tick(n.end)), [0x80 | channel, pitch, 0]],
            ]
          }),
        ...take.pedals.flatMap(([a, b]): [number, number[]][] => [
          [tick(a), [0xb0 | channel, 64, 127]],
          [Math.max(tick(a) + 1, tick(b)), [0xb0 | channel, 64, 0]],
        ]),
      ])
    ),
  ]
  return Uint8Array.from([
    ...chunk("MThd", [0, 1, 0, tracks.length, TICKS >> 8, TICKS & 255]),
    ...tracks.flat(),
  ])
}
