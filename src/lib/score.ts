import { clusters } from "./hands.ts"
import { detectKey, parseKey, spell, type Key } from "./theory.ts"
import type { Chord, Exercise, Hand, Notation, Note, Take } from "./types.ts"

/** Ticks per quarter note. Holds 32nds (3), sixteenths (6) and triplets (8)
 * exactly — the finer resolution lets fast runs read as 32nds, not chords. */
export const TPQ = 24

// ---------------------------------------------------------------- the beat

export type Grid = {
  /** Times of consecutive beats, covering the whole section. */
  beats: number[]
  meter: number
  /** Index in `beats` where the first bar starts. Can be negative. */
  origin: number
  tempo: number
  /** False when there was nothing to follow and the tempo is a guess. */
  tracked: boolean
}

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

export function buildGrid(
  take: Pick<Take, "beats" | "downbeats" | "notes">,
  start: number,
  end: number,
  notation: Notation = {}
): Grid {
  let beats = take.beats.filter((b, i, all) => !i || b - all[i - 1] > 0.12)
  const near = beats.filter((b) => b >= start - 4 && b <= end + 4)
  const tracked = near.length >= 4
  if (!tracked) {
    const first = take.notes[0]?.start ?? start
    beats = [first, first + 0.6, first + 1.2]
  } else beats = near
  const step = median(beats.slice(1).map((b, i) => b - beats[i]))
  // The tracker sometimes skips a beat in a rubato phrase. Fill the hole.
  beats = beats.flatMap((b, i) => {
    const next = beats[i + 1]
    const missing = next ? Math.round((next - b) / step) - 1 : 0
    return missing > 0 && missing < 4
      ? Array.from(
          { length: missing + 1 },
          (_, k) => b + (k * (next - b)) / (missing + 1)
        )
      : [b]
  })
  const pulse = notation.pulse ?? 1
  if (pulse === 2)
    beats = beats.flatMap((b, i) =>
      i + 1 < beats.length ? [b, (b + beats[i + 1]) / 2] : [b]
    )
  if (pulse === 0.5) {
    const down = take.downbeats.find((d) => d >= beats[0] - 0.05)
    const odd = down === undefined ? 0 : nearest(beats, down) % 2
    beats = beats.filter((_, i) => i % 2 === odd)
  }
  if (beats.length < 2) beats = [beats[0] ?? start, (beats[0] ?? start) + step]
  const lead = beats[1] - beats[0]
  while (beats[0] > start - 0.2) beats.unshift(beats[0] - lead)
  const tail = beats[beats.length - 1] - beats[beats.length - 2]
  while (beats[beats.length - 1] < end + 2 * tail)
    beats.push(beats[beats.length - 1] + tail)

  const downs = take.downbeats
    .filter((d) => d >= beats[0] - 0.05 && d <= beats[beats.length - 1])
    .map((d) => nearest(beats, d))
  const gaps = downs.slice(1).map((d, i) => d - downs[i])
  const votes = new Map<number, number>()
  for (const g of gaps)
    if (g >= 2 && g <= 7) votes.set(g, (votes.get(g) ?? 0) + 1)
  let meter =
    notation.meter ?? [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 4
  // Two-beat bars are nearly always a tracker hearing cut time.
  if (!notation.meter && meter === 2) meter = 4
  const phases = Array<number>(meter).fill(0)
  for (const d of downs) phases[d % meter]++
  const phase =
    (((phases.indexOf(Math.max(...phases)) + (notation.shift ?? 0)) % meter) +
      meter) %
    meter
  const firstNote = take.notes.length
    ? toBeat(beats, Math.min(...take.notes.map((n) => n.start)))
    : toBeat(beats, start)
  const origin = Math.floor((firstNote + 0.12 - phase) / meter) * meter + phase
  return {
    beats,
    meter,
    origin,
    tempo: 60 / median(beats.slice(1).map((b, i) => b - beats[i])),
    tracked,
  }
}

function nearest(values: number[], target: number) {
  let best = 0
  values.forEach((v, i) => {
    if (Math.abs(v - target) < Math.abs(values[best] - target)) best = i
  })
  return best
}

/** Seconds → fractional beat index. */
export function toBeat(beats: number[], time: number) {
  let low = 0,
    high = beats.length - 2
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (beats[mid] <= time) low = mid
    else high = mid - 1
  }
  return low + (time - beats[low]) / (beats[low + 1] - beats[low])
}
export function toTime(beats: number[], beat: number) {
  const i = Math.max(0, Math.min(beats.length - 2, Math.floor(beat)))
  return beats[i] + (beat - i) * (beats[i + 1] - beats[i])
}

// ------------------------------------------------------------- the rhythm

type Event = { tick: number; end: number; notes: Note[]; grace?: Note[] }

const GRIDS = [
  { points: [0, 1], ticks: [0, 24], cost: 0 },
  { points: [0, 0.5, 1], ticks: [0, 12, 24], cost: 0.002 },
  { points: [0, 1 / 3, 2 / 3, 1], ticks: [0, 8, 16, 24], cost: 0.014 },
  { points: [0, 0.25, 0.5, 0.75, 1], ticks: [0, 6, 12, 18, 24], cost: 0.018 },
  // Eight to the beat, for a fast run. Costs more, so it only wins when the
  // coarser grids would pile notes onto the same tick.
  {
    points: [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1],
    ticks: [0, 3, 6, 9, 12, 15, 18, 21, 24],
    cost: 0.03,
  },
]
const SWING = { points: [0, 0.63, 1], ticks: [0, 12, 24], cost: 0.002 }

export function isSwung(positions: number[]) {
  const byBeat = new Map<number, number[]>()
  for (const p of positions) {
    const b = Math.floor(p + 0.12)
    byBeat.set(b, [...(byBeat.get(b) ?? []), p - b])
  }
  let long = 0,
    even = 0
  for (const at of byBeat.values()) {
    const off = at.filter((f) => f > 0.2)
    if (off.length !== 1) continue
    if (off[0] > 0.565 && off[0] < 0.75) long++
    if (off[0] > 0.42 && off[0] < 0.55) even++
  }
  return long >= 3 && long > even
}

/** Snap one hand to the simplest rhythm that explains when it was played. */
function quantize(notes: Note[], grid: Grid, swing: boolean): Event[] {
  const beat = (t: number) => toBeat(grid.beats, t) - grid.origin
  // A tight window here so a fast run reads as separate notes, not one chord.
  // (Hand-splitting and the chat keep the looser default.)
  let groups = clusters(notes, 0.025).map((g) => ({
    at: beat(g[0].start),
    notes: g,
    grace: undefined as Note[] | undefined,
  }))
  // A crushed neighbour just before a longer note is an ornament, not rhythm.
  // A chain of equally short notes is a run, so it must resolve onto a note
  // that is clearly longer — otherwise the whole run collapses to grace notes.
  groups = groups.filter((g, i) => {
    const next = groups[i + 1]
    if (!next || g.notes.length > 1) return true
    const [note] = g.notes
    const span = note.end - note.start
    const gap = next.notes[0].start - note.start
    const landing = Math.max(...next.notes.map((n) => n.end - n.start))
    const crushed =
      gap < 0.09 &&
      span < 0.16 &&
      landing > 2 * span &&
      next.notes.some((n) => Math.abs(n.pitch - note.pitch) <= 2)
    if (crushed) next.grace = [...(g.grace ?? []), note]
    return !crushed
  })
  const byBeat = new Map<number, typeof groups>()
  for (const g of groups) {
    const b = Math.floor(g.at)
    byBeat.set(b, [...(byBeat.get(b) ?? []), g])
  }
  const events = new Map<number, Event>()
  for (const [b, list] of [...byBeat].sort((x, y) => x[0] - y[0])) {
    let best: { cost: number; ticks: number[] } | undefined
    for (const option of swing ? [...GRIDS, SWING] : GRIDS) {
      let cost = option.cost
      const ticks = list.map((g) => {
        const f = g.at - b
        const k = nearest(option.points, f)
        cost += (option.points[k] - f) ** 2
        return option.ticks[k]
      })
      cost += (ticks.length - new Set(ticks).size) * 0.05
      if (!best || cost < best.cost) best = { cost, ticks }
    }
    list.forEach((g, i) => {
      const tick = Math.max(0, b * TPQ + best!.ticks[i])
      const release = Math.max(...g.notes.map((n) => beat(n.end))) * TPQ
      const old = events.get(tick)
      if (old) {
        old.notes.push(...g.notes)
        old.end = Math.max(old.end, release)
      } else
        events.set(tick, { tick, end: release, notes: g.notes, grace: g.grace })
    })
  }
  const list = [...events.values()].sort((a, b) => a.tick - b.tick)
  list.forEach((e, i) => {
    const next = list[i + 1]?.tick ?? Infinity
    // Hold to the next note unless there is a rest worth writing.
    const release = Math.ceil((e.end - 4) / 12) * 12
    e.end =
      next - release < 18 || release >= next
        ? Math.min(next, Math.max(release, e.tick + 12))
        : Math.max(release, e.tick + 12)
    if (e.end > next) e.end = next
    e.notes = [...new Map(e.notes.map((n) => [n.pitch, n])).values()].sort(
      (a, b) => a.pitch - b.pitch
    )
  })
  return list
}

// ----------------------------------------------------------- the engraving

type Piece = {
  tick: number
  length: number
  notes: Note[] | null
  grace?: Note[]
  tieFrom: boolean
  tieTo: boolean
  triplet: boolean
}

const TYPES: Record<number, [string, number]> = {
  96: ["whole", 0],
  72: ["half", 1],
  48: ["half", 0],
  36: ["quarter", 1],
  24: ["quarter", 0],
  18: ["eighth", 1],
  12: ["eighth", 0],
  9: ["16th", 1],
  6: ["16th", 0],
  3: ["32nd", 0],
}

function pieces(events: Event[], total: number, meter: number): Piece[] {
  const triplets = new Set<number>()
  for (const e of events)
    for (const t of [e.tick, e.end])
      if (t % TPQ === 8 || t % TPQ === 16) triplets.add(Math.floor(t / TPQ))
  const settle = (t: number) => {
    const b = Math.floor(t / TPQ)
    return triplets.has(b) ? b * TPQ + Math.round((t - b * TPQ) / 8) * 8 : t
  }
  const spans: { from: number; to: number; event: Event | null }[] = []
  let at = 0
  for (const e of events) {
    const from = settle(e.tick)
    const to = Math.min(total, settle(e.end))
    if (from >= total || to <= from) continue
    if (from > at) spans.push({ from: at, to: from, event: null })
    spans.push({ from, to, event: e })
    at = to
  }
  if (at < total) spans.push({ from: at, to: total, event: null })

  const bar = meter * TPQ
  const result: Piece[] = []
  for (const { from, to, event } of spans) {
    let cursor = from
    while (cursor < to) {
      const inBar = cursor % bar
      const barEnd = cursor - inBar + bar
      const beatStart = Math.floor(cursor / TPQ) * TPQ
      const pos = cursor - beatStart
      const left = Math.min(to, barEnd) - cursor
      // Keep the middle of a 4/4 bar visible.
      const wall = meter === 4 && inBar < 48 && inBar > 0 ? 48 - inBar : left
      const room = Math.min(left, wall)
      const triplet = triplets.has(beatStart / TPQ)
      let length: number
      if (pos === 0 && room >= TPQ) {
        length = TPQ * Math.min(4, Math.floor(room / TPQ))
        if (event && room === 36 && !triplets.has(beatStart / TPQ + 1))
          length = 36
      } else if (triplet) length = Math.min(room, TPQ - pos)
      else if (
        event &&
        pos === 12 &&
        room >= TPQ &&
        !triplets.has(beatStart / TPQ + 1) &&
        left === TPQ
      )
        length = TPQ
      else {
        length = Math.min(room, TPQ - pos)
        if (!event && length === 18) length = pos ? 6 : 12
      }
      result.push({
        tick: cursor,
        length,
        notes: event?.notes ?? null,
        grace: cursor === from ? event?.grace : undefined,
        tieFrom: !!event && cursor > from,
        tieTo: !!event && cursor + length < to,
        triplet: triplet && length < TPQ,
      })
      cursor += length
    }
  }
  return result
}

const escape = (s: string) =>
  s.replace(
    /[<>&"]/g,
    (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!
  )

/** "7(b9,#11)" → "7(♭9,♯11)", as a chart prints it. */
export const pretty = (s: string) =>
  s
    .replace(/b(?=\d)/g, "♭")
    .replace(/#(?=\d)/g, "♯")
    .replace(/^([A-G])b/, "$1♭")
    .replace(/^([A-G])#/, "$1♯")
    .replace(/\/([A-G])b/, "/$1♭")
    .replace(/\/([A-G])#/, "/$1♯")

function harmony(symbol: string) {
  const m = /^([A-G])([#b♯♭]?)([^/]*)(?:\/([A-G])([#b♯♭]?))?$/.exec(
    symbol.trim()
  )
  if (!m)
    return `<harmony><root><root-step text="">C</root-step></root><kind text="${escape(symbol)}">other</kind></harmony>`
  const alter = (s?: string) => (s ? (/[#♯]/.test(s) ? 1 : -1) : 0)
  return (
    `<harmony><root><root-step>${m[1]}</root-step>${m[2] ? `<root-alter>${alter(m[2])}</root-alter>` : ""}</root>` +
    `<kind text="${escape(pretty(m[3]))}">other</kind>` +
    (m[4]
      ? `<bass><bass-step>${m[4]}</bass-step>${m[5] ? `<bass-alter>${alter(m[5])}</bass-alter>` : ""}</bass>`
      : "") +
    "</harmony>"
  )
}

const ACCIDENTALS: Record<string, string> = {
  "-2": "flat-flat",
  "-1": "flat",
  "0": "natural",
  "1": "sharp",
  "2": "double-sharp",
}

function writeStaff(
  list: Piece[],
  staff: 1 | 2,
  barStart: number,
  barLength: number,
  key: Key,
  transpose: number
) {
  const inBar = list.filter(
    (p) => p.tick >= barStart && p.tick < barStart + barLength
  )
  const voice = staff === 1 ? 1 : 5
  if (inBar.every((p) => !p.notes))
    return `<note><rest measure="yes"/><duration>${barLength}</duration><voice>${voice}</voice><staff>${staff}</staff></note>`
  const seen = new Map<string, number>()
  const signature = (letter: string) => {
    const order = "FCGDAEB"
    const i = order.indexOf(letter)
    return key.fifths > i ? 1 : -key.fifths > 6 - i ? -1 : 0
  }
  // Beam what shares a beat, and pairs of plain eighths across two beats.
  const beams = new Map<Piece, string>()
  const short = (p: Piece) =>
    !!p.notes && (p.triplet ? p.length === 8 : p.length < TPQ)
  const plain = (b: number) => {
    const own = inBar.filter((p) => Math.floor((p.tick - barStart) / TPQ) === b)
    return (
      own.length === 2 &&
      own.every((p) => p.notes && p.length === 12 && !p.triplet)
    )
  }
  const groupOf = (p: Piece) => {
    const b = Math.floor((p.tick - barStart) / TPQ)
    const half = b - (b % 2)
    return barLength === 96 && plain(half) && plain(half + 1) ? half : b
  }
  // How many beams a note carries: eighth 1, sixteenth 2, 32nd 3.
  const depth = (q?: Piece) =>
    !q || !short(q) ? 0 : q.triplet || q.length >= 12 ? 1 : q.length < 6 ? 3 : 2
  let run: Piece[] = []
  const flush = () => {
    if (run.length > 1)
      run.forEach((p, i) => {
        const main =
          i === 0 ? "begin" : i === run.length - 1 ? "end" : "continue"
        let xml = `<beam number="1">${main}</beam>`
        // Secondary (16th) and tertiary (32nd) beams, each following whether
        // its neighbours reach the same depth.
        for (const level of [2, 3]) {
          if (depth(p) < level) continue
          const before = depth(run[i - 1]) >= level
          const after = depth(run[i + 1]) >= level
          const span =
            before && after
              ? "continue"
              : after
                ? "begin"
                : before
                  ? "end"
                  : i === 0
                    ? "forward hook"
                    : "backward hook"
          xml += `<beam number="${level}">${span}</beam>`
        }
        beams.set(p, xml)
      })
    run = []
  }
  for (const p of inBar) {
    if (!short(p) || (run.length && groupOf(p) !== groupOf(run[0]))) flush()
    if (short(p)) run.push(p)
  }
  flush()

  const accidental = (letter: string, octave: number, alter: number) => {
    const slot = letter + octave
    const current = seen.get(slot) ?? signature(letter)
    seen.set(slot, alter)
    return current === alter
      ? ""
      : `<accidental>${ACCIDENTALS[alter]}</accidental>`
  }
  const pitch = (n: Note) => {
    const s = spell(n.pitch + transpose, key)
    return {
      ...s,
      xml: `<pitch><step>${s.letter}</step>${s.alter ? `<alter>${s.alter}</alter>` : ""}<octave>${s.octave}</octave></pitch>`,
    }
  }
  let xml = ""
  inBar.forEach((p, i) => {
    const beat = Math.floor(p.tick / TPQ)
    const same = (q?: Piece) =>
      q && q.triplet && Math.floor(q.tick / TPQ) === beat
    const tuplet = p.triplet
      ? (same(inBar[i - 1]) ? "" : '<tuplet type="start" bracket="no"/>') +
        (same(inBar[i + 1]) ? "" : '<tuplet type="stop"/>')
      : ""
    const [type, dots] = p.triplet
      ? [p.length === 16 ? "quarter" : "eighth", 0]
      : (TYPES[p.length] ?? ["quarter", 0])
    const timing =
      `<voice>${voice}</voice><type>${type}</type>` +
      "<dot/>".repeat(dots as number)
    const modification = p.triplet
      ? "<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>"
      : ""
    if (!p.notes) {
      xml += `<note><rest/><duration>${p.length}</duration>${timing}${modification}<staff>${staff}</staff>${tuplet ? `<notations>${tuplet}</notations>` : ""}</note>`
      return
    }
    for (const g of p.grace ?? []) {
      const s = pitch(g)
      xml += `<note id="${g.id}"><grace slash="yes"/>${s.xml}<voice>${voice}</voice><type>eighth</type>${accidental(s.letter, s.octave, s.alter)}<staff>${staff}</staff></note>`
    }
    p.notes.forEach((n, k) => {
      const s = pitch(n)
      const tie =
        (p.tieFrom ? '<tie type="stop"/>' : "") +
        (p.tieTo ? '<tie type="start"/>' : "")
      const tied =
        (p.tieFrom ? '<tied type="stop"/>' : "") +
        (p.tieTo ? '<tied type="start"/>' : "")
      const mark = p.tieFrom
        ? (seen.set(s.letter + s.octave, s.alter), "")
        : accidental(s.letter, s.octave, s.alter)
      const notations = (k ? "" : tuplet) + tied
      // A tied note is drawn more than once. Later heads get their own id.
      const id = n.id + (p.tieFrom ? "-t" + p.tick : "")
      xml +=
        `<note id="${id}">${k ? "<chord/>" : ""}${s.xml}<duration>${p.length}</duration>${tie}${timing}${mark}${modification}<staff>${staff}</staff>` +
        (k ? "" : (beams.get(p) ?? "")) +
        (notations ? `<notations>${notations}</notations>` : "") +
        "</note>"
    })
  })
  return xml
}

export type Score = {
  xml: string
  key: Key
  meter: number
  tempo: number
  swing: boolean
  bars: number
  /** Written position of every note. Bar and beat both count from 1. */
  positions: Map<string, { bar: number; beat: number }>
}

function engrave(
  hands: Record<Hand, Event[]>,
  options: {
    key: Key
    meter: number
    tempo: number
    swing: boolean
    title: string
    chords: { tick: number; symbol: string }[]
    transpose: number
  }
): Score {
  const { key, meter, tempo, swing, transpose } = options
  const bar = meter * TPQ
  const last = Math.max(
    TPQ,
    ...[...hands.L, ...hands.R].map((e) => Math.min(e.end, e.tick + bar))
  )
  const bars = Math.max(1, Math.ceil(last / bar))
  const total = bars * bar
  const right = pieces(hands.R, total, meter)
  const left = pieces(hands.L, total, meter)
  let body = ""
  for (let b = 0; b < bars; b++) {
    const start = b * bar
    body += `<measure number="${b + 1}">`
    if (!b)
      body +=
        `<attributes><divisions>${TPQ}</divisions><key><fifths>${key.fifths}</fifths><mode>${key.minor ? "minor" : "major"}</mode></key>` +
        `<time><beats>${meter}</beats><beat-type>4</beat-type></time><staves>2</staves>` +
        `<clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>` +
        `<direction placement="above"><direction-type>${swing ? "<words>Swing  </words></direction-type><direction-type>" : ""}<metronome><beat-unit>quarter</beat-unit><per-minute>${Math.round(tempo)}</per-minute></metronome></direction-type><staff>1</staff><sound tempo="${Math.round(tempo)}"/></direction>`
    let at = 0
    for (const c of options.chords)
      if (c.tick >= start && c.tick < start + bar) {
        const to = c.tick - start
        if (to > at)
          body += `<forward><duration>${to - at}</duration></forward>`
        at = Math.max(at, to)
        body += harmony(c.symbol)
      }
    if (at) body += `<backup><duration>${at}</duration></backup>`
    body += writeStaff(right, 1, start, bar, key, transpose)
    body += `<backup><duration>${bar}</duration></backup>`
    body += writeStaff(left, 2, start, bar, key, transpose)
    body += "</measure>"
  }
  const positions = new Map<string, { bar: number; beat: number }>()
  for (const e of [...hands.R, ...hands.L])
    for (const n of [...e.notes, ...(e.grace ?? [])])
      positions.set(n.id, {
        bar: Math.floor(e.tick / bar) + 1,
        beat: Math.round(((e.tick % bar) / TPQ) * 100) / 100 + 1,
      })
  return {
    xml:
      `<?xml version="1.0" encoding="UTF-8"?><score-partwise version="4.0"><work><work-title>${escape(options.title)}</work-title></work>` +
      `<identification><encoding><software>Shed</software></encoding></identification>` +
      `<part-list><score-part id="P1"><part-name print-object="no">Piano</part-name></score-part></part-list><part id="P1">${body}</part></score-partwise>`,
    key,
    meter,
    tempo,
    swing,
    bars,
    positions,
  }
}

export function scoreTake(
  take: Take,
  start: number,
  end: number,
  options: {
    notation?: Notation
    chords?: Chord[]
    title?: string
    transpose?: number
    key?: Key
  } = {}
): Score & { grid: Grid } {
  const grid = buildGrid(take, start, end, options.notation)
  const swing =
    options.notation?.swing ??
    isSwung(clusters(take.notes).map((g) => toBeat(grid.beats, g[0].start)))
  const key =
    options.key ?? parseKey(options.notation?.key) ?? detectKey(take.notes)
  const hand = (h: Hand) =>
    quantize(
      take.notes.filter((n) => n.hand === h),
      grid,
      swing
    )
  const score = engrave(
    { L: hand("L"), R: hand("R") },
    {
      key,
      meter: grid.meter,
      tempo: grid.tempo,
      swing,
      title: options.title ?? "",
      transpose: options.transpose ?? 0,
      // Symbols closer than a beat would print on top of each other.
      chords: (options.chords ?? [])
        .map((c) => ({
          tick: Math.max(
            0,
            Math.round((toBeat(grid.beats, c.start) - grid.origin) * 2) * 12
          ),
          symbol: c.symbol,
        }))
        .reduce<{ tick: number; symbol: string }[]>(
          (kept, c) =>
            kept.length && c.tick - kept[kept.length - 1].tick < TPQ
              ? kept
              : [...kept, c],
          []
        ),
    }
  )
  return { ...score, grid }
}

export function scoreExercise(
  exercise: Exercise,
  transpose = 0,
  key?: Key
): Score {
  const hand = (h: Hand) => {
    const events = new Map<number, Event>()
    exercise.notes.forEach((n, i) => {
      if (n.hand !== h) return
      const tick = snap(n.beat)
      const note = {
        id: "x" + i,
        start: n.beat,
        end: n.beat + n.beats,
        pitch: n.pitch,
        velocity: 72,
        hand: h,
      }
      const end = Math.max(tick + 6, snap(n.beat + n.beats))
      const old = events.get(tick)
      if (old) {
        old.notes.push(note)
        old.end = Math.max(old.end, end)
      } else events.set(tick, { tick, end, notes: [note] })
    })
    const list = [...events.values()].sort((a, b) => a.tick - b.tick)
    list.forEach((e, i) => {
      e.end = Math.min(e.end, list[i + 1]?.tick ?? Infinity)
      e.notes.sort((a, b) => a.pitch - b.pitch)
    })
    return list
  }
  return engrave(
    { L: hand("L"), R: hand("R") },
    {
      key: key ?? parseKey(exercise.key) ?? parseKey("C")!,
      meter: exercise.meter,
      tempo: exercise.tempo,
      swing: false,
      title: exercise.title,
      transpose,
      chords: (exercise.chords ?? []).map((c) => ({
        tick: Math.round(c.beat * 2) * 12,
        symbol: c.symbol,
      })),
    }
  )
}

/** Nearest sixteenth or triplet, whichever the beat fraction means. */
function snap(beat: number) {
  const whole = Math.floor(beat + 1e-6)
  const f = beat - whole
  let best = 0
  for (const t of [0, 6, 8, 12, 16, 18, 24])
    if (Math.abs(t / TPQ - f) < Math.abs(best / TPQ - f)) best = t
  return whole * TPQ + best
}
