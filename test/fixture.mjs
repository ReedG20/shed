// Plays a ii-V-I in C on the bundled piano samples, so the test knows exactly
// which notes the models should hear and ships no one else's recording.
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { promisify } from "node:util"
import { root } from "./app.mjs"

const run = promisify(execFile)
const beat = 0.5
const chords = [
  [0, [50, 53, 57, 60]], // Dm7
  [4, [43, 53, 59, 64]], // G13
  [8, [48, 52, 59, 62]], // Cmaj9
  [12, [48, 52, 59, 62]],
]
const line = [74, 77, 81, 84, 83, 80, 77, 76, 79, 76, 74, 72, 71, 74, 76, 79]
/** [beat, pitch, beats] */
export const score = [
  ...chords.flatMap(([at, pitches]) => pitches.map((p) => [at, p, 3.6])),
  ...line.map((p, i) => [i, p, 0.9]),
]
export const seconds = 16 * beat + 1.5

export async function render(path) {
  const ffmpeg = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"].find(
    (f) => existsSync(f)
  )
  if (!ffmpeg) throw Error("The smoke test needs ffmpeg")
  const names = { 0: "C", 3: "Ds", 6: "Fs", 9: "A" }
  const inputs = []
  const filters = score.map(([at, pitch, beats], i) => {
    const near = [0, 1, -1].map((d) => pitch + d).find((p) => p % 12 in names)
    inputs.push(
      "-i",
      join(
        root,
        "public/piano",
        names[near % 12] + (Math.floor(near / 12) - 1) + ".mp3"
      )
    )
    const length = beats * beat
    return (
      `[${i}]aresample=44100,asetrate=${44100 * 2 ** ((pitch - near) / 12)},aresample=44100,` +
      `atrim=0:${length + 0.15},afade=out:st=${length}:d=0.15,adelay=${at * beat * 1000 + 300}:all=1[n${i}]`
    )
  })
  const mix =
    score.map((_, i) => `[n${i}]`).join("") +
    `amix=${score.length}:normalize=0,volume=0.6,apad=whole_dur=${seconds}[out]`
  await run(ffmpeg, [
    ...["-v", "error", "-y", ...inputs],
    ...[
      "-filter_complex",
      filters.join(";") + ";" + mix,
      "-map",
      "[out]",
      "-ac",
      "2",
      path,
    ],
  ])
}
