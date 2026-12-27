import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { fit, font, ink, tint, useFrame } from "./canvas"
import { isBlack, layout } from "./lib/keys"
import { pretty, type Grid } from "./lib/score"
import {
  degree,
  chordAt,
  noteName,
  transposeSymbol,
  type Key,
} from "./lib/theory"
import type { Chord, Note, Overlay } from "./lib/types"
import { player } from "./player"
import { useDark } from "./settings"
import { synth } from "./synth"

export type Labels = "names" | "degrees" | "off"
type Box = { note: Note; x: number; y: number; w: number; h: number }
type Chip = { id: string; x: number; y: number; w: number; h: number }

const KEYS = 46
const RULER = 26
const CHORDS = 36
const FALL_GUTTER = 74

export function Roll({
  falling,
  notes,
  start,
  end,
  grid,
  chords,
  symbols,
  overlays,
  focus,
  labels,
  range,
  transpose,
  musicKey,
  selection,
  lit,
  onSelect,
  onFocus,
  onMenu,
}: {
  falling: boolean
  notes: Note[]
  start: number
  end: number
  grid: Grid
  chords?: Chord[]
  /** Write the chords along the top. */
  symbols: boolean
  overlays: Overlay[]
  focus?: string
  labels: Labels
  range: [number, number]
  transpose: number
  musicKey: Key
  selection: ReadonlySet<string>
  /** Notes pointed at from the chat. */
  lit?: ReadonlySet<string>
  onSelect: (ids: string[], add?: boolean) => void
  onFocus: (id?: string) => void
  onMenu: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const layer = useRef<HTMLCanvasElement | null>(null)
  const view = useRef({
    scale: 0,
    offset: start,
    follow: true,
    width: 0,
    auto: true,
    goal: NaN,
  })
  const boxes = useRef<Box[]>([])
  const chips = useRef<Chip[]>([])
  const drag = useRef<{
    kind: "marquee" | "loop"
    x: number
    y: number
    x2: number
    y2: number
    moved: boolean
    add: boolean
  } | null>(null)
  const [tip, setTip] = useState<{ x: number; y: number; note: Note } | null>(
    null
  )
  const dark = useDark()
  const top = RULER + (symbols && chords?.length ? CHORDS : 0)
  const duration = end - start

  const chordName = (c: Chord) =>
    pretty(transposeSymbol(c.symbol, transpose, musicKey))
  const roles = new Map<string, string>()
  const member = new Map<string, Overlay>()
  const shown = focus ? overlays.filter((o) => o.id === focus) : overlays
  for (const o of shown) {
    for (const id of o.notes) if (!member.has(id)) member.set(id, o)
    for (const [id, text] of Object.entries(o.noteLabels ?? {}))
      roles.set(id, text)
  }
  const label = (n: Note) => {
    if (roles.has(n.id)) return roles.get(n.id)
    if (labels === "off") return
    if (labels === "degrees") {
      const role = degree(n.pitch, chordAt(chords, n.start)?.symbol)
      if (role) return role
    }
    return noteName(n.pitch + transpose, musicKey, false)
  }

  // A new section starts fitted to the window.
  useLayoutEffect(() => {
    view.current = {
      scale: 0,
      offset: start,
      follow: true,
      width: 0,
      auto: true,
      goal: NaN,
    }
  }, [start, end, falling])

  /** Seconds to pixels along the time axis, for the current frame. */
  function axis(width: number, height: number) {
    const v = view.current
    if (falling) {
      if (!v.scale) v.scale = 120
      const now = player.time
      return {
        of: (t: number) => height - (t - now) * v.scale,
        time: (_: number, y: number) => now + (height - y) / v.scale,
      }
    }
    const room = width - KEYS
    const fitted = room / (duration + 0.35)
    if (!v.scale || (v.auto && v.width !== width)) {
      v.scale = Math.max(fitted, 62)
      v.offset = start - 0.15
    }
    v.scale = Math.max(fitted, Math.min(600, v.scale))
    v.width = width
    const seen = room / v.scale
    const last = end + 0.2 - seen
    if (!Number.isNaN(v.goal)) {
      v.offset += (v.goal - v.offset) * 0.2
      if (Math.abs(v.goal - v.offset) < 0.01 || player.playing) v.goal = NaN
    } else if (player.playing && v.follow && duration > seen) {
      const goal = player.time - seen * 0.38
      v.offset += (goal - v.offset) * 0.14
    }
    v.offset = Math.max(
      start - 0.15,
      Math.min(Math.max(start - 0.15, last), v.offset)
    )
    return {
      of: (t: number) => KEYS + (t - v.offset) * v.scale,
      time: (x: number) => v.offset + (x - KEYS) / v.scale,
    }
  }

  const redraw = useFrame(() => {
    if (!canvas.current) return
    const { context: c, width, height } = fit(canvas.current)
    const { of } = axis(width, height)
    const now = player.time
    const [low, high] = range
    const keys = layout(low, high, width - FALL_GUTTER)
    const plot = height - top
    const row = Math.min(17, plot / (high - low + 1))
    const spare = (plot - row * (high - low + 1)) / 2
    const lane = (p: number) => top + spare + (high - p) * row
    const at = (n: Note): Box => {
      const p = n.pitch + transpose
      const long = Math.max(n.end - n.start, 0.035)
      if (falling) {
        const k = keys.at(p)
        const h = Math.max(6, long * view.current.scale - 1)
        return {
          note: n,
          x: FALL_GUTTER + k.x + 1,
          y: of(n.start) - h,
          w: k.width - 2,
          h,
        }
      }
      return {
        note: n,
        x: of(n.start),
        y: lane(p) + 0.75,
        w: Math.max(5, long * view.current.scale - 1.5),
        h: row - 1.5,
      }
    }
    boxes.current = notes.map(at)
    const box = new Map(boxes.current.map((b) => [b.note.id, b]))

    // ---- the page: key lanes and the beat
    if (falling) {
      for (let p = keys.low; p <= keys.high; p++) {
        const k = keys.at(p)
        if (k.black) {
          c.fillStyle = ink(dark, dark ? 0.13 : 0.028)
          if (dark) c.fillStyle = "rgb(0 0 0 / .16)"
          c.fillRect(FALL_GUTTER + k.x, 0, k.width, height)
        } else if (p % 12 === 0 || p % 12 === 5) {
          c.fillStyle = ink(dark, p % 12 ? 0.05 : 0.11)
          c.fillRect(FALL_GUTTER + k.x, 0, 0.5, height)
        }
      }
    } else {
      for (let p = low; p <= high; p++) {
        if (isBlack(p)) {
          c.fillStyle = dark ? "rgb(0 0 0 / .16)" : "rgb(0 0 0 / .026)"
          c.fillRect(KEYS, lane(p), width, row)
        }
        if (p % 12 === 0 || p % 12 === 5) {
          c.fillStyle = ink(dark, p % 12 ? 0.045 : 0.1)
          c.fillRect(KEYS, lane(p) + row, width, 0.5)
        }
      }
    }
    const loop = player.loop
    c.textBaseline = "middle"
    c.textAlign = "left"
    grid.beats.forEach((t, i) => {
      if (t < start - 0.3 || t > end + 0.3) return
      const position = i - grid.origin
      const bar = ((position % grid.meter) + grid.meter) % grid.meter === 0
      const number = Math.floor(position / grid.meter) + 1
      const p = of(t)
      c.fillStyle = ink(dark, bar ? 0.17 : 0.055)
      if (falling) c.fillRect(FALL_GUTTER, p, width, bar ? 1 : 0.5)
      else c.fillRect(p, bar ? 6 : top, bar ? 1 : 0.5, height)
      if (bar && number > 0 && grid.tracked) {
        c.fillStyle = ink(dark, 0.42)
        c.font = font(11, 500)
        if (falling) c.fillText(String(number), 10, p - 9)
        else c.fillText(String(number), p + 5, 13)
      }
    })

    // ---- chord symbols
    c.font = font(15, 560)
    for (const chord of (symbols && chords) || []) {
      const p = of(chord.start)
      const q = of(chord.end)
      const on = now >= chord.start - 0.02 && now < chord.end - 0.02
      c.fillStyle = ink(dark, on ? 0.95 : 0.58)
      if (falling) {
        c.font = font(14, 580)
        c.fillText(chordName(chord), 10, p - 26, FALL_GUTTER - 14)
        if (chord.roman) {
          c.font = font(10.5, 450)
          c.fillStyle = ink(dark, 0.4)
          c.fillText(pretty(chord.roman), 10, p - 41, FALL_GUTTER - 14)
        }
        c.fillStyle = ink(dark, on ? 0.6 : 0.2)
        c.fillRect(FALL_GUTTER - 7, q + 2, 2, p - q - 4)
      } else {
        const x = Math.max(KEYS + 6, p + 6)
        if (q < KEYS || p > width) continue
        c.save()
        c.beginPath()
        c.rect(p, RULER, q - p - 3, CHORDS)
        c.clip()
        // Quick changes shrink to fit. Those that can't fit show as they pass.
        const room = q - x - 2
        const text = chordName(chord)
        c.font = font(15, 580)
        const size = Math.min(15, (15 * room) / c.measureText(text).width)
        if (size >= 9) {
          c.font = font(size, 580)
          c.fillText(text, x, RULER + 10)
        }
        if (chord.roman && size >= 9) {
          c.font = font(10.5, 450)
          c.fillStyle = ink(dark, 0.42)
          if (c.measureText(pretty(chord.roman)).width < room)
            c.fillText(pretty(chord.roman), x, RULER + 25)
        }
        c.restore()
        c.fillStyle = ink(dark, on ? 0.6 : 0.16)
        c.fillRect(p + 1, RULER + CHORDS - 3, q - p - 4, 2)
      }
    }

    // ---- marks: a highlighter stroke behind each idea
    const hull = (layer.current ??= document.createElement("canvas"))
    const ratio = window.devicePixelRatio || 1
    if (
      hull.width !== canvas.current.width ||
      hull.height !== canvas.current.height
    ) {
      hull.width = canvas.current.width
      hull.height = canvas.current.height
    }
    const h = hull.getContext("2d")!
    const bounds = new Map<string, [number, number, number, number]>()
    for (const o of shown) {
      const colour = tint(o.tint, dark)
      if (o.range) {
        let [a, b] = o.range.map(of)
        // A single moment still needs something to see.
        if (Math.abs(b - a) < 8) {
          const middle = (a + b) / 2
          ;[a, b] = falling
            ? [middle + 4, middle - 4]
            : [middle - 4, middle + 4]
          c.fillStyle = colour
          if (falling) c.fillRect(FALL_GUTTER, middle - 0.75, width, 1.5)
          else c.fillRect(middle - 0.75, top, 1.5, height)
        }
        c.fillStyle = colour
        c.globalAlpha = dark ? 0.09 : 0.07
        if (falling) c.fillRect(FALL_GUTTER, b, width, a - b)
        else c.fillRect(a, top, b - a, height)
        c.globalAlpha = 0.9
        if (falling) c.fillRect(FALL_GUTTER, b, 2, a - b)
        else c.fillRect(a, top, b - a, 2)
        c.globalAlpha = 1
        bounds.set(
          o.id,
          falling ? [FALL_GUTTER + 6, b, 0, a - b] : [a, top + 24, b - a, 0]
        )
      }
      const members = o.notes
        .flatMap((id) => box.get(id) ?? [])
        .sort(
          (a, b) => a.note.start - b.note.start || a.note.pitch - b.note.pitch
        )
      if (!members.length) continue
      h.setTransform(1, 0, 0, 1, 0, 0)
      h.clearRect(0, 0, hull.width, hull.height)
      h.setTransform(ratio, 0, 0, ratio, 0, 0)
      h.fillStyle = h.strokeStyle = colour
      h.lineCap = "round"
      h.lineWidth = falling ? 12 : Math.max(8, row + 3)
      let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity]
      members.forEach((b, i) => {
        h.beginPath()
        h.roundRect(b.x - 5, b.y - 5, b.w + 10, b.h + 10, 8)
        h.fill()
        x1 = Math.min(x1, b.x)
        y1 = Math.min(y1, b.y)
        x2 = Math.max(x2, b.x + b.w)
        y2 = Math.max(y2, b.y + b.h)
        const next = members[i + 1]
        if (
          !next ||
          members.length > 28 ||
          next.note.start - b.note.start > 0.9 ||
          Math.abs(next.note.pitch - b.note.pitch) > 14
        )
          return
        h.beginPath()
        const head = (m: Box): [number, number] =>
          falling ? [m.x + m.w / 2, m.y + m.h - 5] : [m.x + 5, m.y + m.h / 2]
        h.moveTo(...head(b))
        h.lineTo(...head(next))
        h.stroke()
      })
      c.globalAlpha = dark ? 0.24 : 0.17
      c.drawImage(hull, 0, 0, width, height)
      c.globalAlpha = 1
      bounds.set(o.id, [x1, y1, x2 - x1, y2 - y1])
    }

    // ---- notes
    const busy = shown.some((o) => o.notes.length)
    for (const b of boxes.current) {
      if (b.x > width || b.x + b.w < 0 || b.y > height || b.y + b.h < 0)
        continue
      const n = b.note
      const o = member.get(n.id)
      const playing =
        now >= n.start - 0.01 &&
        now < Math.max(n.end, n.start + 0.08) &&
        player.playing
      const pointed = lit?.has(n.id)
      const outside = loop && (n.start < loop[0] - 0.02 || n.start > loop[1])
      const loud = 0.62 + (n.velocity / 127) * 0.38
      let alpha = busy && !o ? (focus ? 0.3 : 0.55) : 1
      if (lit?.size) alpha = pointed ? 1 : 0.22
      if (outside) alpha *= 0.4
      if (playing) alpha = Math.max(alpha, 0.85)
      const right = n.hand === "R"
      const base = o
        ? tint(o.tint, dark)
        : right
          ? dark
            ? "#f3f3f3"
            : "#2b2b2d"
          : dark
            ? "#9a9a9e"
            : "#8a8a90"
      c.globalAlpha = alpha * loud
      c.fillStyle = base
      c.beginPath()
      c.roundRect(b.x, b.y, b.w, b.h, Math.min(4, b.h / 2, b.w / 2))
      c.fill()
      c.globalAlpha = 1
      if (playing) {
        c.save()
        c.shadowColor = base
        c.shadowBlur = 11
        c.fill()
        c.restore()
      }
      if (selection.has(n.id) || pointed) {
        c.strokeStyle = tint("blue", dark)
        if (pointed && !selection.has(n.id)) c.strokeStyle = ink(dark, 0.75)
        c.lineWidth = 2
        c.beginPath()
        c.roundRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4, 6)
        c.stroke()
      }
      const text = label(n)
      const size = falling
        ? Math.min(11, b.w * 0.62)
        : Math.min(11.5, b.h - 1.5)
      const role = roles.has(n.id)
      if (text && (size >= 6.5 || (role && !falling))) {
        c.font = font(size, 620)
        c.globalAlpha = Math.max(0.35, alpha)
        c.fillStyle = dark ? "#111111" : "#ffffff"
        const wide = c.measureText(text).width
        if (falling) {
          c.textAlign = "center"
          if (b.h > size + 3 && wide < b.w + 1)
            c.fillText(text, b.x + b.w / 2, b.y + b.h - size / 2 - 3)
          c.textAlign = "left"
        } else if (wide + 6 < b.w && size >= 7)
          c.fillText(text, b.x + 4, b.y + b.h / 2 + 0.5)
        else if (role) {
          // Claude labelled it on purpose, so give it room beside the note.
          c.fillStyle = tint(o?.tint ?? "blue", dark)
          c.font = font(Math.max(9.5, size), 640)
          c.fillText(text, b.x + b.w + 3, b.y + b.h / 2 + 0.5)
        }
        c.globalAlpha = 1
      }
    }

    // ---- arrows between voices
    for (const o of shown)
      for (const link of o.links ?? []) {
        const a = box.get(link.from)
        const b = box.get(link.to)
        if (!a || !b) continue
        const colour = tint(o.tint, dark)
        const from = falling
          ? [a.x + a.w / 2, a.y]
          : [a.x + Math.min(a.w, 40), a.y + a.h / 2]
        const to = falling
          ? [b.x + b.w / 2, b.y + b.h + 2]
          : [b.x - 3, b.y + b.h / 2]
        const mid = [
          (from[0] + to[0]) / 2 + (falling ? 14 : 0),
          (from[1] + to[1]) / 2 - (falling ? 0 : 16),
        ]
        c.strokeStyle = c.fillStyle = colour
        c.lineWidth = 1.75
        c.beginPath()
        c.moveTo(from[0], from[1])
        c.quadraticCurveTo(mid[0], mid[1], to[0], to[1])
        c.stroke()
        const angle = Math.atan2(to[1] - mid[1], to[0] - mid[0])
        c.beginPath()
        c.moveTo(to[0], to[1])
        for (const side of [-0.45, 0.45])
          c.lineTo(
            to[0] - 7 * Math.cos(angle + side),
            to[1] - 7 * Math.sin(angle + side)
          )
        c.fill()
        if (link.label) {
          c.font = font(10, 600)
          c.fillText(link.label, mid[0] + 4, mid[1] + 3)
        }
      }

    // ---- everything outside the loop recedes
    if (loop && !falling) {
      c.fillStyle = dark ? "rgb(20 20 20 / .28)" : "rgb(255 255 255 / .4)"
      const [a, b] = [of(loop[0]), of(loop[1])]
      if (loop[0] > start + 0.05) c.fillRect(KEYS, 0, a - KEYS, height)
      if (loop[1] < end - 0.05) c.fillRect(b, 0, width - b, height)
      c.fillStyle = ink(dark, 0.55)
      c.fillRect(Math.max(KEYS, a), 0, b - Math.max(KEYS, a), 3)
    }

    // ---- labels sit above their notes and never cover each other
    chips.current = []
    for (const o of shown) {
      const at = bounds.get(o.id)
      if (!at) continue
      c.font = font(11.5, 580)
      const w = c.measureText(o.label).width + 16
      const tall = 21
      const left = falling ? FALL_GUTTER + 4 : KEYS + 4
      let x = Math.max(left, Math.min(width - w - 6, at[0] - 5))
      let y = at[1] - tall - 9
      if (
        at[0] + at[2] < left ||
        at[0] > width ||
        y > height ||
        at[1] + at[3] < 0
      )
        continue
      if (y < top + 3)
        y = Math.min(height - tall - 4, falling ? 6 : at[1] + at[3] + 9)
      for (let tries = 0; tries < 8; tries++) {
        const hit = chips.current.find(
          (k) =>
            x < k.x + k.w + 4 &&
            x + w + 4 > k.x &&
            y < k.y + k.h + 3 &&
            y + tall + 3 > k.y
        )
        if (!hit) break
        if (hit.x + hit.w + 6 + w < width) x = hit.x + hit.w + 6
        else y = hit.y - tall - 4 > top ? hit.y - tall - 4 : hit.y + hit.h + 4
      }
      const colour = tint(o.tint, dark)
      c.fillStyle = dark ? "#202020" : "#ffffff"
      c.beginPath()
      c.roundRect(x, y, w, tall, 8)
      c.save()
      c.shadowColor = "rgb(0 0 0 / .16)"
      c.shadowBlur = 5
      c.shadowOffsetY = 1
      c.fill()
      c.restore()
      c.globalAlpha = dark ? 0.2 : 0.13
      c.fillStyle = colour
      c.fill()
      c.globalAlpha = 1
      c.fillText(o.label, x + 8, y + tall / 2 + 0.5)
      chips.current.push({ id: o.id, x, y, w, h: tall })
    }

    // ---- the start marker
    if (player.start >= start && player.start <= end) {
      const p = of(player.start)
      c.fillStyle = tint("pink", dark)
      c.beginPath()
      if (falling) {
        c.moveTo(FALL_GUTTER, p + 0.5)
        c.lineTo(FALL_GUTTER + 5.5, p - 8)
        c.lineTo(FALL_GUTTER + 11, p + 0.5)
      } else if (p >= KEYS - 1) {
        c.moveTo(p, height - 11)
        c.lineTo(p + 8, height - 5.5)
        c.lineTo(p, height)
      }
      c.fill()
    }

    // ---- playhead and the keys on the left
    if (falling) {
      c.fillStyle = ink(dark, 0.5)
      c.fillRect(FALL_GUTTER, height - 1.5, width, 1.5)
    } else {
      const x = of(now)
      if (x >= KEYS - 1) {
        c.fillStyle = dark ? "#ffffff" : "#000000"
        c.fillRect(x - 0.75, 0, 1.5, height)
        c.beginPath()
        c.roundRect(x - 4.5, 0, 9, 9, [0, 0, 5, 5])
        c.fill()
      }
      const sounding = new Map<number, string>()
      for (const n of notes)
        if (now >= n.start - 0.01 && now < Math.max(n.end, n.start + 0.08)) {
          const o = member.get(n.id)
          sounding.set(n.pitch + transpose, tint(o?.tint ?? "blue", dark))
        }
      c.clearRect(0, 0, KEYS - 4, height)
      for (let p = low; p <= high; p++) {
        const y = lane(p)
        const black = isBlack(p)
        const on = sounding.get(p)
        c.fillStyle =
          on ??
          (black
            ? dark
              ? "#1b1b1b"
              : "#47474a"
            : dark
              ? "#58585a"
              : "#ffffff")
        c.beginPath()
        c.roundRect(
          black ? 0 : 0,
          y + 0.4,
          black ? 25 : KEYS - 8,
          row - 0.8,
          [0, 3, 3, 0]
        )
        c.fill()
        if (!black && !dark) {
          c.strokeStyle = "rgb(0 0 0 / .09)"
          c.lineWidth = 0.5
          c.stroke()
        }
        if (p % 12 === 0) {
          c.fillStyle = on ? (dark ? "#111" : "#fff") : ink(dark, 0.5)
          c.font = font(Math.min(9.5, row), 560)
          c.textAlign = "right"
          c.fillText("C" + (p / 12 - 1), KEYS - 12, y + row / 2 + 0.5)
          c.textAlign = "left"
        }
      }
    }
    const d = drag.current
    if (d?.moved && d.kind === "marquee") {
      c.fillStyle = tint("blue", dark)
      c.strokeStyle = tint("blue", dark)
      const r = [
        Math.min(d.x, d.x2),
        Math.min(d.y, d.y2),
        Math.abs(d.x2 - d.x),
        Math.abs(d.y2 - d.y),
      ] as const
      c.globalAlpha = 0.12
      c.fillRect(...r)
      c.globalAlpha = 0.7
      c.lineWidth = 1
      c.strokeRect(...r)
      c.globalAlpha = 1
    }
    if (d?.moved && d.kind === "loop") {
      c.fillStyle = ink(dark, 0.12)
      if (falling)
        c.fillRect(0, Math.min(d.y, d.y2), width, Math.abs(d.y2 - d.y))
      else c.fillRect(Math.min(d.x, d.x2), 0, Math.abs(d.x2 - d.x), height)
    }
    return !Number.isNaN(view.current.goal)
  }, canvas)

  // Bring an opened mark, or notes named in the chat, into the window.
  const target = [...(lit ?? overlays.find((o) => o.id === focus)?.notes ?? [])]
  const targetRange = overlays.find((o) => o.id === focus)?.range
  const targetKey = target.join() + targetRange
  useEffect(() => {
    const v = view.current
    if (player.playing && focus) v.follow = true
    if (falling || !v.scale || player.playing) return
    const times = notes.filter((n) => target.includes(n.id)).map((n) => n.start)
    const [a, b] = targetRange ?? [Math.min(...times), Math.max(...times)]
    if (!Number.isFinite(a)) return
    const seen = (v.width - KEYS) / v.scale
    if (a >= v.offset && b <= v.offset + seen - 0.3) return
    v.follow = false
    v.goal = Math.max(
      start - 0.15,
      Math.min(
        Math.max(start - 0.15, end + 0.2 - seen),
        a - Math.max(0.3, (seen - (b - a)) / 2)
      )
    )
    redraw.current()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey, falling])

  // Wheel listeners must be active to stop the page from bouncing.
  useEffect(() => {
    const element = canvas.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      setTip(null)
      const v = view.current
      v.goal = NaN
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * 0.01)
        if (falling) v.scale = Math.max(40, Math.min(420, v.scale * factor))
        else {
          const x = e.offsetX - KEYS
          const t = v.offset + x / v.scale
          v.scale *= factor
          v.auto = false
          v.offset = t - x / v.scale
        }
      } else if (falling)
        player.seek(player.time - (e.deltaY + e.deltaX) / v.scale)
      else {
        v.follow = false
        v.offset +=
          (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) /
          v.scale
      }
      redraw.current()
    }
    element.addEventListener("wheel", wheel, { passive: false })
    return () => element.removeEventListener("wheel", wheel)
  }, [falling, redraw])

  const point = (e: React.PointerEvent | React.MouseEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    return [e.clientX - r.x, e.clientY - r.y] as const
  }
  const hit = (x: number, y: number) =>
    boxes.current.findLast(
      (b) =>
        x >= b.x - 2 && x <= b.x + b.w + 2 && y >= b.y - 1 && y <= b.y + b.h + 1
    )
  const chipAt = (x: number, y: number) =>
    chips.current.find(
      (k) => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h
    )
  const timeAt = (x: number, y: number) =>
    axis(canvas.current!.clientWidth, canvas.current!.clientHeight).time(x, y)

  const release = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (!d.moved) {
      if (selection.size && !d.add) onSelect([])
      else if (focus) onFocus()
      else {
        view.current.follow = true
        player.cue(Math.max(start, Math.min(end, timeAt(d.x, d.y))))
      }
    } else if (d.kind === "loop") {
      const [a, b] = [timeAt(d.x, d.y), timeAt(d.x2, d.y2)].sort(
        (p, q) => p - q
      )
      if (b - a > 0.2) player.setLoop([Math.max(start, a), Math.min(end, b)])
    } else {
      const [l, r] = [Math.min(d.x, d.x2), Math.max(d.x, d.x2)]
      const [t, b] = [Math.min(d.y, d.y2), Math.max(d.y, d.y2)]
      onSelect(
        boxes.current
          .filter((k) => k.x < r && k.x + k.w > l && k.y < b && k.y + k.h > t)
          .map((k) => k.note.id),
        d.add
      )
    }
    redraw.current()
  }

  return (
    <div className="roll">
      <canvas
        ref={canvas}
        tabIndex={0}
        role="application"
        aria-label={`Piano roll with ${notes.length} notes. Arrow keys move through the notes.`}
        onKeyDown={(e) => {
          if (e.altKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
            e.preventDefault()
            const at = notes.findIndex((n) => selection.has(n.id))
            const next =
              notes[at < 0 ? 0 : at + (e.key === "ArrowRight" ? 1 : -1)]
            if (next) {
              onSelect([next.id])
              player.cue(next.start)
            }
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          const found = hit(...point(e))
          if (found && !selection.has(found.note.id)) onSelect([found.note.id])
          if (found || selection.size) onMenu()
        }}
        onPointerDown={(e) => {
          if (e.button) return
          const [x, y] = point(e)
          setTip(null)
          const chip = chipAt(x, y)
          if (chip) return onFocus(focus === chip.id ? undefined : chip.id)
          const found = hit(x, y)
          if (found) {
            const add = e.shiftKey || e.metaKey
            onSelect([found.note.id], add)
            const n = found.note
            if (player.playing) {
              view.current.follow = true
              if (!add) player.cueNote(n)
              return
            }
            void synth.load().then(() => {
              synth.resume()
              if (!player.playing)
                synth.play(
                  n.pitch + transpose,
                  n.velocity,
                  synth.now,
                  Math.min(1.2, n.end - n.start + 0.2)
                )
            })
            return
          }
          e.currentTarget.setPointerCapture(e.pointerId)
          const ruler = falling ? x < FALL_GUTTER : y < RULER
          drag.current = {
            kind: ruler ? "loop" : "marquee",
            x,
            y,
            x2: x,
            y2: y,
            moved: false,
            add: e.shiftKey || e.metaKey,
          }
        }}
        onPointerMove={(e) => {
          const [x, y] = point(e)
          const d = drag.current
          if (d) {
            // The button came up somewhere we never heard about.
            if (!(e.buttons & 1)) return release()
            d.x2 = x
            d.y2 = y
            d.moved ||= Math.hypot(x - d.x, y - d.y) > 4
            return redraw.current()
          }
          const found = hit(x, y)
          e.currentTarget.style.cursor =
            found || chipAt(x, y) ? "pointer" : "default"
          if (found?.note !== tip?.note)
            setTip(
              found
                ? {
                    x: found.x + Math.min(found.w, 60) / 2,
                    y: found.y,
                    note: found.note,
                  }
                : null
            )
        }}
        onPointerLeave={() => setTip(null)}
        onPointerCancel={() => {
          drag.current = null
          redraw.current()
        }}
        onPointerUp={release}
        onLostPointerCapture={release}
      />
      {tip && (
        <div className="tip" style={{ left: tip.x, top: tip.y }}>
          <b>{noteName(tip.note.pitch + transpose, musicKey)}</b>
          {(() => {
            const chord = chordAt(chords, tip.note.start)
            const role = degree(tip.note.pitch, chord?.symbol)
            return chord && role ? (
              <span>
                {role} of {chordName(chord)}
              </span>
            ) : null
          })()}
          <small>
            {tip.note.hand === "R" ? "Right" : "Left"} hand · velocity{" "}
            {tip.note.velocity}
          </small>
        </div>
      )}
    </div>
  )
}
