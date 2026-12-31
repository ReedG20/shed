import { Chord as TonalChord, Note as TonalNote } from "tonal"
import type { Chord, Note } from "./types.ts"

const LETTERS = ["F", "C", "G", "D", "A", "E", "B"]
const LETTER_PC: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
}
/** Tonics on the line of fifths, C = 0. */
export const MAJOR_KEYS = [
  "C",
  "G",
  "D",
  "A",
  "E",
  "B",
  "Gb",
  "Db",
  "Ab",
  "Eb",
  "Bb",
  "F",
]
export const MINOR_KEYS = [
  "C",
  "G",
  "D",
  "A",
  "E",
  "B",
  "F#",
  "C#",
  "G#",
  "Eb",
  "Bb",
  "F",
]

export type Spelled = { letter: string; alter: number; octave: number }

/** Position on the line of fifths: F = -1, C = 0, G = 1, F# = 6, Bb = -2. */
function fifthOf(name: string) {
  const letter = LETTERS.indexOf(name[0].toUpperCase()) - 1
  const sharps = (name.match(/[#♯]/g) ?? []).length
  const flats = (name.slice(1).match(/[b♭]/g) ?? []).length
  return letter + 7 * (sharps - flats)
}

export type Key = {
  tonic: string
  minor: boolean
  fifths: number
  name: string
}

export function parseKey(text: string | undefined): Key | undefined {
  const match = /^\s*([A-Ga-g])([#b♯♭]?)\s*(.*)$/.exec(text ?? "")
  if (!match) return
  const tonic =
    match[1].toUpperCase() + match[2].replace("♯", "#").replace("♭", "b")
  const rest = match[3].trim()
  const minor =
    /^(m|min|minor|-|dorian|aeolian|phrygian)/.test(rest) && !/^maj/i.test(rest)
  let fifths = fifthOf(tonic) - (minor ? 3 : 0)
  // Nobody reads G# major. Respell anything past six accidentals.
  let name = tonic
  if (Math.abs(fifths) > 6) {
    fifths += fifths > 0 ? -12 : 12
    const f = fifths + (minor ? 3 : 0)
    name = nameFifth(f)
  }
  return {
    tonic: name,
    minor,
    fifths,
    name: name + (minor ? " minor" : " major"),
  }
}

function nameFifth(f: number) {
  const index = (((f + 1) % 7) + 7) % 7
  const alter = Math.floor((f + 1) / 7)
  return LETTERS[index] + (alter > 0 ? "#".repeat(alter) : "b".repeat(-alter))
}

/** Spell a MIDI pitch the way a reader in this key expects it. */
export function spell(pitch: number, key?: Key): Spelled {
  const pc = ((pitch % 12) + 12) % 12
  // Five flats' worth below the tonic and six above covers every chromatic
  // note once: b9, b3, b13, b7 as flats and the #11 as a sharp.
  const home = key ? fifthOf(key.tonic) : 0
  const base = (((pc * 7 - home + 5) % 12) + 12) % 12
  let f = home - 5 + base
  if (f > 12) f -= 12
  if (f < -8) f += 12
  const name = nameFifth(f)
  const alter =
    name.length === 1 ? 0 : name[1] === "#" ? name.length - 1 : 1 - name.length
  const octave = Math.floor((pitch - alter) / 12) - 1
  return { letter: name[0], alter, octave }
}

export function noteName(pitch: number, key?: Key, octave = true) {
  const s = spell(pitch, key)
  const sign = s.alter > 0 ? "♯".repeat(s.alter) : "♭".repeat(-s.alter)
  return s.letter + sign + (octave ? s.octave : "")
}

/** "Eb4", "F#3", "Bb" → MIDI. Undefined when it is not a note name. */
export function parsePitch(text: string) {
  const match = /^([A-Ga-g])([#b♯♭x]*)(-?\d)$/.exec(text.trim())
  if (!match) return
  let alter = 0
  for (const c of match[2])
    alter += c === "x" ? 2 : c === "#" || c === "♯" ? 1 : -1
  return LETTER_PC[match[1].toUpperCase()] + alter + 12 * (Number(match[3]) + 1)
}

// Krumhansl-Kessler profiles.
const MAJOR = [
  6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88,
]
const MINOR = [
  6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17,
]

function correlation(a: number[], b: number[]) {
  const ma = a.reduce((x, y) => x + y, 0) / a.length
  const mb = b.reduce((x, y) => x + y, 0) / b.length
  let top = 0,
    da = 0,
    db = 0
  for (let i = 0; i < a.length; i++) {
    top += (a[i] - ma) * (b[i] - mb)
    da += (a[i] - ma) ** 2
    db += (b[i] - mb) ** 2
  }
  return top / Math.sqrt(da * db || 1)
}

export function detectKey(notes: Pick<Note, "pitch" | "start" | "end">[]): Key {
  const weight = Array<number>(12).fill(0)
  for (const n of notes)
    weight[n.pitch % 12] += Math.min(n.end - n.start, 1.5) + 0.1
  let best = parseKey("C major")!,
    score = -Infinity
  for (let i = 0; i < 12; i++) {
    const turned = weight.map((_, k) => weight[(k + ((i * 7) % 12)) % 12])
    for (const [profile, names, mode] of [
      [MAJOR, MAJOR_KEYS, " major"],
      [MINOR, MINOR_KEYS, " minor"],
    ] as const) {
      const value = correlation(turned, profile)
      if (value > score) {
        score = value
        best = parseKey(names[i] + mode)!
      }
    }
  }
  return best
}

export function transposeKey(key: Key, semitones: number): Key {
  const pc = (((fifthOf(key.tonic) * 7 + semitones) % 12) + 12) % 12
  const index = (pc * 7) % 12
  return parseKey(
    (key.minor ? MINOR_KEYS : MAJOR_KEYS)[index] +
      (key.minor ? " minor" : " major")
  )!
}

/** Move the roots inside a chord symbol, keeping its quality. */
export function transposeSymbol(symbol: string, semitones: number, key?: Key) {
  if (!semitones) return symbol
  return symbol.replace(
    /(^|\/)([A-G])([#b♯♭]?)/g,
    (_, lead: string, letter: string, sign: string) => {
      const pc =
        LETTER_PC[letter] + (/[#♯]/.test(sign) ? 1 : sign ? -1 : 0) + semitones
      const s = spell(60 + (((pc % 12) + 12) % 12), key)
      return (
        lead +
        s.letter +
        (s.alter > 0 ? "#".repeat(s.alter) : "b".repeat(-s.alter))
      )
    }
  )
}

/** Name what is sounding. Quick and local, so it can follow the playhead. */
export function nameChord(pitches: number[], key?: Key): string | undefined {
  const sorted = [...new Set(pitches)].sort((a, b) => a - b)
  const names = [
    ...new Set(
      sorted.map((p) => {
        const s = spell(p, key)
        return (
          s.letter + (s.alter > 0 ? "#".repeat(s.alter) : "b".repeat(-s.alter))
        )
      })
    ),
  ]
  if (names.length < 3) return
  const found = TonalChord.detect(names)
  // The first match is built on the bass note, which is how players hear it.
  const plain = found.find((c) => !c.includes("/")) ?? found[0]
  // Passing notes produce names nobody would write. Say nothing instead.
  if (
    !plain ||
    plain.length > 9 ||
    /sus.*[b#]\d|[b#]\d.*[b#]\d/.test(plain.slice(2))
  )
    return
  return plain.replace(/M(?=$|\/)/, "")
}

const DEGREES = [
  "1",
  "♭9",
  "9",
  "♭3",
  "3",
  "11",
  "♯11",
  "5",
  "♭13",
  "13",
  "♭7",
  "7",
]
/** The role of a note over a chord symbol, e.g. "♭13" for Db over F7. */
export function degree(pitch: number, symbol: string | undefined) {
  const root = /^([A-G])([#b♯♭]?)/.exec(symbol ?? "")
  if (!root || !symbol) return
  const pc = LETTER_PC[root[1]] + (/[#♯]/.test(root[2]) ? 1 : root[2] ? -1 : 0)
  const step = (((pitch - pc) % 12) + 12) % 12
  const quality = symbol.slice(root[0].length)
  const minor = /^(m(?!aj)|-|min|dim|°|ø|o)/.test(quality)
  if (
    step === 3 &&
    !minor &&
    /7|9|13|alt/.test(quality) &&
    !/maj|Δ|M7/.test(quality)
  )
    return "♯9"
  if (step === 6 && /dim|°|ø|b5|♭5/.test(quality)) return "♭5"
  if (step === 8 && /aug|\+|#5|♯5/.test(quality)) return "♯5"
  if (step === 9 && (/6/.test(quality) || !/7|9|11|13/.test(quality)))
    return "6"
  if (step === 9 && /dim|°|o7/.test(quality)) return "♭♭7"
  return DEGREES[step]
}

export function chordAt(chords: Chord[] | undefined, time: number) {
  return chords?.find((c) => time >= c.start - 0.03 && time < c.end - 0.03)
}

/** Pitch classes (0 = C) of a chord symbol, for building a bass line.
 * `bass` is the slash note if any, else the root. Undefined if unparseable. */
export function chordPitches(
  symbol: string
): { root: number; bass: number; tones: number[] } | undefined {
  const plain = symbol.replace(/♯/g, "#").replace(/♭/g, "b")
  const [base, slash] = plain.split("/")
  const c = TonalChord.get(base.trim())
  if (c.empty || !c.tonic) return
  const root = TonalNote.chroma(c.tonic)
  if (root === undefined) return
  // tonal's chroma is relative to the chord root; rotate it back to absolute.
  const tones = [...c.chroma]
    .flatMap((bit, i) => (bit === "1" ? [(root + i) % 12] : []))
    .sort((a, b) => a - b)
  const slashPc = slash ? TonalNote.chroma(slash.trim()) : undefined
  return { root, bass: slashPc ?? root, tones }
}
