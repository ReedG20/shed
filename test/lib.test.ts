import assert from "node:assert/strict"
import { createRequire } from "node:module"
import test from "node:test"
import { carry } from "../src/lib/ask.ts"
import { swingHats, walkingBass } from "../src/lib/bass.ts"
import { splitHands } from "../src/lib/hands.ts"
import { writeMidi } from "../src/lib/midi.ts"
import { classify, dayKey, shiftDay, streak } from "../src/lib/practice.ts"
import {
  buildGrid,
  isSwung,
  scoreExercise,
  scoreTake,
  toBeat,
  toTime,
  TPQ,
} from "../src/lib/score.ts"
import {
  chordPitches,
  degree,
  detectKey,
  nameChord,
  noteName,
  parseKey,
  parsePitch,
  transposeKey,
  transposeSymbol,
} from "../src/lib/theory.ts"
import type { Chord, Note, Take } from "../src/lib/types.ts"

let next = 0
const note = (
  start: number,
  length: number,
  pitch: number,
  hand: "L" | "R" = "R"
): Note => ({
  id: "n" + ++next,
  start,
  end: start + length,
  pitch,
  velocity: 70,
  hand,
})
const steady = (tempo: number, count: number, meter = 4) => {
  const beats = Array.from({ length: count }, (_, i) => (i * 60) / tempo)
  return { beats, downbeats: beats.filter((_, i) => i % meter === 0) }
}
const take = (notes: Note[], beats = steady(120, 17)): Take => ({
  notes,
  pedals: [],
  seconds: 0,
  ...beats,
})
/** Every measure must add up, in both staves, or notation software rejects it. */
function checkBars(xml: string, length: number) {
  for (const [, bar] of xml.matchAll(/<measure[^>]*>(.*?)<\/measure>/gs))
    for (const staff of [1, 2]) {
      let sum = 0
      for (const [n] of bar.matchAll(/<note[ >].*?<\/note>/gs)) {
        if (
          !n.includes(`<staff>${staff}</staff>`) ||
          n.includes("<chord/>") ||
          n.includes("<grace")
        )
          continue
        sum += Number(/<duration>(\d+)/.exec(n)![1])
      }
      assert.equal(sum, length)
    }
}

test("spells notes for the key a reader is in", () => {
  assert.equal(noteName(63, parseKey("C minor")), "E♭4")
  assert.equal(noteName(66, parseKey("G major")), "F♯4")
  assert.equal(noteName(61, parseKey("C major")), "D♭4")
  assert.equal(noteName(68, parseKey("A minor")), "G♯4")
  assert.equal(noteName(59, parseKey("Gb major")), "C♭4")
  assert.equal(noteName(60), "C4")
  assert.equal(parseKey("Dbm")!.name, "C# minor")
  assert.equal(parseKey("F dorian")!.minor, true)
  assert.equal(parseKey("Bbmaj")!.minor, false)
})

test("reads pitch names", () => {
  assert.equal(parsePitch("C4"), 60)
  assert.equal(parsePitch("Eb3"), 51)
  assert.equal(parsePitch("B#3"), 60)
  assert.equal(parsePitch("Cb4"), 59)
  assert.equal(parsePitch("H4"), undefined)
})

test("finds the key and moves it", () => {
  const scale = [58, 60, 62, 63, 65, 67, 69, 70, 65, 62, 58]
  assert.equal(detectKey(scale.map((p, i) => note(i, 1, p))).name, "Bb major")
  assert.equal(transposeKey(parseKey("Eb major")!, 2).name, "F major")
  assert.equal(transposeKey(parseKey("C minor")!, -3).name, "A minor")
  assert.equal(transposeSymbol("Bbmaj7/D", 2), "Cmaj7/E")
  assert.equal(transposeSymbol("F7alt", 3, parseKey("Db")), "Ab7alt")
})

test("names chords and the role of each note", () => {
  assert.equal(nameChord([48, 52, 55, 59]), "Cmaj7")
  assert.match(nameChord([50, 53, 57, 60])!, /^Dm7/)
  assert.equal(nameChord([48, 55]), undefined)
  assert.equal(degree(61, "F7"), "♭13")
  assert.equal(degree(56, "F7"), "♯9")
  assert.equal(degree(56, "Fm7"), "♭3")
  assert.equal(degree(62, "F6"), "6")
  assert.equal(degree(60, undefined), undefined)
})

test("gives a rootless voicing to the left hand and the line to the right", () => {
  const notes = [
    ...[53, 57, 60, 64].map((p) => note(0, 2, p)),
    ...[74, 76, 77, 79, 81, 79, 77, 76].map((p, i) => note(i * 0.25, 0.2, p)),
  ]
  for (const n of splitHands(notes))
    assert.equal(n.hand, n.pitch < 70 ? "L" : "R", n.pitch + " at " + n.start)
})

test("splits a two-handed voicing where both hands can reach", () => {
  const result = splitHands([41, 51, 57, 62, 67, 72].map((p) => note(0, 2, p)))
  for (const hand of ["L", "R"] as const) {
    const p = result.filter((n) => n.hand === hand).map((n) => n.pitch)
    assert.ok(p.length && Math.max(...p) - Math.min(...p) <= 16)
  }
})

test("maps time to beats and back, through a skipped beat", () => {
  const beats = [0, 0.5, 1, 2, 2.5, 3, 3.5, 4]
  const grid = buildGrid(
    { beats, downbeats: [0, 2, 4], notes: [note(0, 1, 60)] },
    0,
    4
  )
  assert.equal(grid.meter, 4)
  assert.ok(
    Math.abs(toBeat(grid.beats, 1.5) - toBeat(grid.beats, 1) - 1) < 1e-6
  )
  assert.ok(
    Math.abs(toTime(grid.beats, toBeat(grid.beats, 1.23)) - 1.23) < 1e-9
  )
  assert.equal(Math.round(grid.tempo), 120)
})

test("still makes bars without any beats", () => {
  const score = scoreTake(
    take([note(3, 0.4, 60)], { beats: [], downbeats: [] }),
    2,
    6
  )
  assert.equal(score.grid.tracked, false)
  checkBars(score.xml, 4 * TPQ)
})

test("writes straight eighths, a triplet and a syncopation", () => {
  const notes = [
    note(0, 0.25, 72),
    note(0.25, 0.25, 74),
    ...[76, 77, 79].map((p, i) => note(0.5 + i / 6, 1 / 6, p)),
    note(1.25, 0.5, 81),
    note(1.75, 0.25, 79),
    note(0, 2, 48, "L"),
  ]
  const score = scoreTake(take(notes), 0, 2)
  checkBars(score.xml, 4 * TPQ)
  assert.equal(score.xml.match(/<tuplet type="start"/g)?.length, 1)
  assert.deepEqual(score.positions.get(notes[1].id), { bar: 1, beat: 1.5 })
  assert.deepEqual(score.positions.get(notes[5].id), { bar: 1, beat: 3.5 })
  assert.match(score.xml, /<type>whole<\/type>/)
})

test("writes a fast run as thirty-seconds, not a chord", () => {
  // Eight notes inside the first beat — a Tatum-style run up the keyboard.
  const run = Array.from({ length: 8 }, (_, i) =>
    note((i * 0.5) / 8, 0.05, 72 + i)
  )
  const score = scoreTake(take([...run, note(0, 2, 48, "L")]), 0, 2)
  checkBars(score.xml, 4 * TPQ)
  // The run reads as its own separate 32nds...
  assert.ok((score.xml.match(/<type>32nd<\/type>/g) ?? []).length >= 6)
  // ...not stacked onto one stem as a chord.
  assert.ok((score.xml.match(/<chord\/>/g) ?? []).length === 0)
  const ids = run.map((n) => score.positions.get(n.id))
  assert.equal(new Set(ids.map((p) => p && p.beat)).size, run.length)
})

test("hears swing and still writes eighths", () => {
  const notes = Array.from({ length: 16 }, (_, i) =>
    note(Math.floor(i / 2) * 0.5 + (i % 2 ? 0.32 : 0), 0.18, 60 + i)
  )
  const score = scoreTake(take(notes), 0, 4)
  assert.equal(score.swing, true)
  assert.doesNotMatch(score.xml, /<tuplet/)
  assert.equal(isSwung([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]), false)
})

test("keeps every bar full for messy human timing in any meter", () => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (const meter of [3, 4, 5]) {
    const notes = Array.from({ length: 160 }, () => {
      const pitch = 36 + Math.floor(random() * 50)
      return note(
        random() * 14,
        0.05 + random() * 1.4,
        pitch,
        pitch < 60 ? "L" : "R"
      )
    }).sort((a, b) => a.start - b.start)
    const score = scoreTake(take(notes, steady(130, 40, meter)), 0, 15)
    assert.equal(score.meter, meter)
    checkBars(score.xml, meter * TPQ)
    const ids = [...score.xml.matchAll(/<note id="([^"]+)"/g)].map((m) => m[1])
    assert.deepEqual(
      ids.filter((id, i) => ids.indexOf(id) !== i),
      []
    )
  }
})

test("engraves an exercise in a new key", () => {
  const score = scoreExercise(
    {
      id: "e",
      title: "Shells & <guide tones>",
      steps: [],
      key: "C major",
      tempo: 90,
      meter: 4,
      chords: [{ beat: 0, symbol: "Dm7" }],
      notes: [
        { pitch: 65, beat: 0, beats: 4, hand: "R" },
        { pitch: 60, beat: 0, beats: 4, hand: "R" },
        { pitch: 38, beat: 0, beats: 4, hand: "L" },
        { pitch: 65, beat: 4, beats: 0.3333, hand: "R" },
        { pitch: 67, beat: 4.3333, beats: 0.3333, hand: "R" },
        { pitch: 69, beat: 4.6667, beats: 0.3333, hand: "R" },
      ],
    },
    2,
    parseKey("D")
  )
  checkBars(score.xml, 4 * TPQ)
  assert.match(score.xml, /&lt;guide tones&gt;/)
  assert.match(score.xml, /<fifths>2<\/fifths>/)
})

test("writes a MIDI file with a track per hand", () => {
  const bytes = writeMidi(take([note(1, 0.5, 60), note(1, 0.5, 48, "L")]), 1)
  const text = new TextDecoder("latin1").decode(bytes)
  assert.equal(text.slice(0, 4), "MThd")
  assert.equal(text.split("MTrk").length - 1, 3)
  assert.ok(text.includes("Left hand"))
})

test("counts streaks without punishing an unfinished today", () => {
  const today = "2026-12-25"
  const day = (active: number) => ({
    active,
    practice: 0,
    loops: 0,
    sections: {},
  })
  const days = {
    "2026-12-20": day(900),
    "2026-12-21": day(20),
    "2026-12-22": day(400),
    "2026-12-23": day(400),
    "2026-12-24": day(400),
    [today]: day(60),
  }
  assert.deepEqual(streak({ days }, today), {
    current: 3,
    best: 3,
    today: false,
  })
  assert.equal(
    streak({ days: { ...days, [today]: day(301) } }, today).current,
    4
  )
  assert.equal(streak({ days: {} }, today).current, 0)
  assert.equal(shiftDay("2026-03-01", -1), "2026-02-28")
  // A session that runs past midnight stays with its evening.
  assert.equal(dayKey(new Date(2026, 11, 26, 1, 30)), today)
})

test("tells practice from browsing and from an empty room", () => {
  const base = {
    now: 1e7,
    playing: false,
    looping: false,
    input: 1e7 - 5000,
    midi: 0,
    drilled: 0,
    focused: true,
  }
  assert.equal(classify(base), "active")
  assert.equal(classify({ ...base, playing: true, looping: true }), "practice")
  assert.equal(classify({ ...base, playing: true }), "active")
  assert.equal(
    classify({ ...base, drilled: 1e7 - 30_000, input: 1e7 - 300_000 }),
    "practice"
  )
  assert.equal(
    classify({ ...base, drilled: 1e7 - 90_000, input: 1e7 - 300_000 }),
    "idle"
  )
  assert.equal(
    classify({ ...base, midi: 1e7 - 2000, focused: false }),
    "practice"
  )
  assert.equal(
    classify({
      ...base,
      playing: true,
      looping: true,
      input: 1e7 - 15 * 60_000,
    }),
    "idle"
  )
})

const { rewrite, tools } = createRequire(import.meta.url)("../claude.cjs")

test("rewrites a copy of the notes and leaves the original alone", () => {
  const notes = [
    { ...note(1, 1, 48, "L"), id: "n1" },
    { ...note(1, 1, 52, "L"), id: "n2" },
    { ...note(1, 1, 72), id: "n3" },
    { ...note(2, 1, 74), id: "n4" },
  ]
  const before = structuredClone(notes)
  const at = { start: 0, end: 4, next: 7 }
  const result = rewrite(
    notes,
    {
      clear: [{ start: 1, end: 2, hand: "L" }],
      change: [
        { note_id: "n4", pitch: "Eb5" },
        { note_id: "n3", end: 1.5 },
      ],
      add: [{ pitch: "E3", start: 1, end: 2, hand: "L" }],
    },
    at
  )
  assert.deepEqual(notes, before)
  assert.deepEqual(
    result.notes.map((n: Note) => [n.id, n.pitch, n.start, n.end]),
    [
      ["r8", 52, 1, 2],
      ["n3", 72, 1, 1.5],
      ["r7", 75, 2, 3],
    ]
  )
  assert.equal(result.next, 9)
  // A mark on the original finds what survived, and drops what did not.
  const mark = {
    id: "a1",
    label: "",
    tint: "blue" as const,
    notes: ["n1", "n2", "n3"],
  }
  assert.deepEqual(carry(mark, result.notes, notes).notes, ["r8", "n3"])

  assert.match(rewrite(notes, {}, at).error, /changes nothing/)
  assert.match(
    rewrite(notes, { remove_note_ids: ["n9"] }, at).error,
    /no note n9/
  )
  const bad = (add: object) =>
    rewrite(
      notes,
      { add: [{ pitch: "C4", start: 1, end: 2, hand: "L", ...add }] },
      at
    ).error
  assert.match(bad({ pitch: "H4" }), /not a note/)
  assert.match(bad({ start: 9, end: 10 }), /outside/)
  assert.match(bad({ end: 1 }), /no length/)
  // Changing a note keeps it, and two changes to it make one note.
  const both = rewrite(
    notes,
    {
      clear: [{ start: 0, end: 4 }],
      change: [
        { note_id: "n3", pitch: "D5" },
        { note_id: "n3", start: 1.5 },
      ],
    },
    at
  )
  assert.deepEqual(
    both.notes.map((n: Note) => [n.pitch, n.start]),
    [[74, 1.5]]
  )
})

test("marks one moment, and says so when a time is outside", async () => {
  const sent: { overlay: { range: number[] } }[] = []
  const server = await tools(
    { notes: [], start: 10, end: 20, nextVersion: 1, nextNote: 1 },
    (e: never) => sent.push(e)
  )
  const mark = server.instance._registeredTools.mark_range.handler
  await mark({ label: "Hit", start: 12 }, {})
  await mark({ label: "Hit", start: 13, end: 13 }, {})
  assert.deepEqual(
    sent.map((e) => e.overlay.range),
    [
      [12, 12],
      [13, 13],
    ]
  )
  assert.equal((await mark({ label: "Hit", start: 25 }, {})).isError, true)
})

test("reads chord tones, including a slash bass", () => {
  assert.deepEqual(chordPitches("Dm7"), {
    root: 2,
    bass: 2,
    tones: [0, 2, 5, 9],
  })
  assert.equal(chordPitches("C/E")?.bass, 4)
  assert.equal(chordPitches("G7♭9")?.root, 7)
  assert.equal(chordPitches("(unparseable)"), undefined)
})

test("walks a bass over the chord changes", () => {
  const beats = steady(120, 17)
  const grid = buildGrid({ ...beats, notes: [note(0, 1, 60)] }, 0, 8)
  const chord = (start: number, end: number, symbol: string): Chord => ({
    id: symbol + start,
    start,
    end,
    symbol,
  })
  const chords = [
    chord(0, 2, "Dm7"),
    chord(2, 4, "G7"),
    chord(4, 8, "Cmaj7"),
  ]
  const line = walkingBass(chords, grid)
  // A note on every beat the chords cover, in the bass register.
  assert.ok(line.length >= 7)
  assert.ok(line.every((n) => n.pitch >= 31 && n.pitch <= 50))
  assert.ok(line.every((n) => beats.beats.includes(n.time)))
  // Each chord lands on its root (or slash note) as it arrives.
  const at = (t: number) => line.find((n) => Math.abs(n.time - t) < 1e-6)!
  assert.equal(at(0).pitch % 12, 2) // D
  assert.equal(at(2).pitch % 12, 7) // G
  assert.equal(at(4).pitch % 12, 0) // C
  // No bass without chords.
  assert.deepEqual(walkingBass(undefined, grid), [])
})

test("puts the swing hi-hat on the backbeats", () => {
  const beats = steady(120, 17)
  const grid = buildGrid({ ...beats, notes: [note(0, 1, 60)] }, 0, 8)
  const chord = (start: number, end: number, symbol: string): Chord => ({
    id: symbol + start,
    start,
    end,
    symbol,
  })
  const hats = swingHats([chord(0, 8, "C")], grid)
  const times = hats.map((h) => h.time)
  // Beats 2 and 4 of each 4/4 bar, never the downbeats.
  assert.deepEqual(times, [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 7.5])
  assert.ok(![0, 1, 2, 3, 4].some((t) => times.includes(t)))
  // The "4" is the accented chick.
  assert.deepEqual(
    hats.filter((h) => h.accent).map((h) => h.time),
    [1.5, 3.5, 5.5, 7.5]
  )
  assert.deepEqual(swingHats(undefined, grid), [])
})
