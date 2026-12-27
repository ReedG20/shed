import { useEffect, useRef, useState } from "react"
import { fit, font, ink, tint, useFrame } from "./canvas"
import { clock } from "./lib/time"
import type { Recording } from "./lib/types"
import { player } from "./player"
import { useDark } from "./settings"
import type { Tool } from "./Transport"

const cache = new Map<string, Promise<Uint8Array>>()
function load(id: string) {
  let peaks = cache.get(id)
  if (!peaks) {
    peaks = fetch("shed://library/" + id + "/peaks.bin").then(async (r) => {
      if (!r.ok) throw Error("No waveform")
      return new Uint8Array(await r.arrayBuffer())
    })
    peaks.catch(() => cache.delete(id))
    cache.set(id, peaks)
  }
  return peaks
}

/** `x` is where the pointer went down. */
type Drag = { x: number; moved: boolean } & (
  | { kind: "scrub"; resume: boolean }
  | { kind: "select"; from: number }
  /** `grab` is how far from the edge itself the handle was picked up. */
  | { kind: "start" | "end"; other: number; grab: number }
  | { kind: "map" }
)

const MAP = 30
const LANE = 22
/** Dragging this close to either side scrolls the zoomed wave. */
const MARGIN = 36

/** The whole recording above, and a zoomed stretch below to choose from. */
export function Waveform({
  recording,
  section,
  loop,
  tool,
  onOpen,
}: {
  recording: Recording
  section?: string
  loop: [number, number] | null
  tool: Tool
  onOpen: (id: string) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [peaks, setPeaks] = useState<Uint8Array>()
  const view = useRef({ start: 0, seconds: 0, follow: true })
  const drag = useRef<Drag | null>(null)
  const draft = useRef<[number, number] | null>(null)
  const pointer = useRef(0)
  const scrolled = useRef(0)
  /** The last range chosen here. The view should not jump to show it. */
  const chosen = useRef<[number, number] | null>(null)
  const dark = useDark()
  const { duration } = recording

  useEffect(() => {
    let stale = false
    load(recording.id).then(
      (p) => !stale && setPeaks(p),
      () => {}
    )
    view.current = { start: 0, seconds: 0, follow: true }
    return () => {
      stale = true
    }
  }, [recording.id])

  const clampView = () => {
    const v = view.current
    v.seconds ||= Math.min(duration, 60)
    v.seconds = Math.max(3, Math.min(duration, v.seconds))
    v.start = Math.max(0, Math.min(duration - v.seconds, v.start))
    return v
  }
  /** Bring whatever is being dragged to the pointer. */
  const track = () => {
    const d = drag.current
    if (!d || d.kind === "map") return
    const v = clampView()
    const x = pointer.current - ("grab" in d ? d.grab : 0)
    const at = v.start + (x / canvas.current!.clientWidth) * v.seconds
    const time = Math.max(0, Math.min(duration, at))
    if (d.kind === "scrub") return player.seek(time)
    if (!d.moved) return
    const from = d.kind === "select" ? d.from : d.other
    draft.current = [Math.min(from, time), Math.max(from, time)]
  }
  /** Scroll while a drag is held at the side. True while there is more. */
  const autoscroll = () => {
    const d = drag.current
    const now = performance.now()
    const seconds = Math.min(0.05, (now - scrolled.current) / 1000)
    scrolled.current = now
    if (!d?.moved || d.kind === "map") return false
    const x = pointer.current
    const right = canvas.current!.clientWidth - MARGIN
    // Only when heading outward, so a drag can begin beside the edge.
    const over =
      x < MARGIN && x < d.x ? x - MARGIN : x > right && x > d.x ? x - right : 0
    if (!over) return false
    const v = clampView()
    const before = v.start
    const speed = Math.max(-2.5, Math.min(2.5, over / MARGIN))
    v.start += speed * v.seconds * 0.5 * seconds
    clampView()
    track()
    return v.start !== before || !seconds
  }
  const redraw = useFrame(() => {
    if (!canvas.current) return
    const more = autoscroll()
    const { context: c, width, height } = fit(canvas.current)
    const v = clampView()
    const now = player.time
    if (player.playing && v.follow && !drag.current) {
      const at = (now - v.start) / v.seconds
      const looped = loop && player.looping
      if (!looped && (at > 0.82 || at < 0))
        v.start += (now - v.seconds * 0.3 - v.start) * 0.16
      clampView()
    }
    const range = draft.current ?? loop
    const detail = MAP + LANE
    const x = (t: number) => ((t - v.start) / v.seconds) * width
    const mx = (t: number) => (t / duration) * width
    const wave = (
      top: number,
      tall: number,
      from: number,
      seconds: number,
      step: number,
      bright: number
    ) => {
      if (!peaks) return
      const middle = top + tall / 2
      for (let px = 0; px < width; px += step) {
        const a = from + (px / width) * seconds
        const b = from + ((px + step) / width) * seconds
        let peak = 0
        for (
          let i = Math.floor(a * 100);
          i <= Math.min(peaks.length - 1, b * 100);
          i++
        )
          if (peaks[i] > peak) peak = peaks[i]
        const h = Math.max(1.5, (peak / 255) ** 0.8 * tall * 0.94)
        const inside = range && b > range[0] && a < range[1]
        const played = a < now
        c.fillStyle = ink(dark, (inside ? 0.82 : played ? 0.42 : 0.25) * bright)
        c.beginPath()
        c.roundRect(px, middle - h / 2, Math.max(1, step - 1), h, 1)
        c.fill()
      }
    }
    // ---- overview
    c.fillStyle = ink(dark, 0.045)
    c.beginPath()
    c.roundRect(0, 0, width, MAP - 6, 6)
    c.fill()
    for (const s of recording.sections) {
      c.fillStyle = tint("blue", dark)
      c.globalAlpha = s.id === section ? 0.42 : 0.2
      c.beginPath()
      c.roundRect(mx(s.start), 0, Math.max(3, mx(s.end - s.start)), MAP - 6, 3)
      c.fill()
      c.globalAlpha = 1
    }
    wave(2, MAP - 10, 0, duration, 2, 0.8)
    if (v.seconds < duration - 0.1) {
      c.strokeStyle = ink(dark, 0.45)
      c.lineWidth = 1.25
      c.beginPath()
      c.roundRect(
        mx(v.start) + 0.6,
        0.6,
        Math.max(8, mx(v.seconds) - 1.2),
        MAP - 7.2,
        5
      )
      c.stroke()
    }
    c.fillStyle = ink(dark, 0.9)
    c.fillRect(mx(now) - 0.5, 0, 1, MAP - 6)

    // ---- time marks
    const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]
    const step = steps.find((s) => (s / v.seconds) * width > 74) ?? 600
    c.font = font(10.5, 450)
    c.textBaseline = "middle"
    for (
      let t = Math.ceil(v.start / step) * step;
      t < v.start + v.seconds;
      t += step
    ) {
      c.fillStyle = ink(dark, 0.07)
      c.fillRect(x(t), detail - 5, 0.5, height)
      c.fillStyle = ink(dark, 0.4)
      if (x(t) < width - 34)
        c.fillText(clock(t, step < 1), x(t) + 4, height - 7)
    }

    // ---- saved sections
    for (const s of recording.sections) {
      const [a, b] = [x(s.start), x(s.end)]
      if (b < 0 || a > width) continue
      const open = s.id === section
      c.fillStyle = tint("blue", dark)
      c.globalAlpha = open ? 1 : 0.55
      c.beginPath()
      c.roundRect(a, MAP + 1, b - a, 17, 6)
      c.globalAlpha = open ? (dark ? 0.32 : 0.18) : 0.1
      c.fill()
      c.globalAlpha = 1
      c.save()
      c.clip()
      c.font = font(11, open ? 600 : 500)
      c.globalAlpha = open ? 1 : 0.75
      c.fillText(s.name, Math.max(a, 0) + 7, MAP + 10)
      c.restore()
      c.globalAlpha = 1
    }

    // ---- the zoomed wave and the chosen range
    const tall = height - detail - 16
    if (range) {
      const [a, b] = [x(range[0]), x(range[1])]
      c.fillStyle = ink(dark, dark ? 0.1 : 0.06)
      c.beginPath()
      c.roundRect(a, detail - 2, b - a, tall + 4, 7)
      c.fill()
    }
    wave(detail + 2, tall - 4, v.start, v.seconds, 3, 1)
    if (range)
      for (const edge of [0, 1]) {
        const at = x(range[edge])
        c.fillStyle = dark ? "#ffffff" : "#1c1c1e"
        c.beginPath()
        c.roundRect(at - 1.5 + (edge ? -1.5 : 1.5), detail - 2, 3, tall + 4, 2)
        c.fill()
        c.beginPath()
        c.roundRect(
          at - 3.5 + (edge ? -1.5 : 1.5),
          detail + tall / 2 - 11,
          7,
          22,
          4
        )
        c.fill()
      }
    if (range && draft.current) {
      const text = (range[1] - range[0]).toFixed(1) + " s"
      c.font = font(11.5, 600)
      const w = c.measureText(text).width + 14
      const at = Math.max(
        2,
        Math.min(width - w - 2, (x(range[0]) + x(range[1]) - w) / 2)
      )
      c.fillStyle = dark ? "#f2f2f2" : "#1c1c1e"
      c.beginPath()
      c.roundRect(at, detail + 4, w, 20, 10)
      c.fill()
      c.fillStyle = dark ? "#111" : "#fff"
      c.fillText(text, at + 7, detail + 14.5)
    }
    // ---- the start marker, a flag standing on the bottom edge
    const flag = x(player.start)
    const foot = detail + tall + 2
    c.fillStyle = tint("pink", dark)
    c.globalAlpha = 0.45
    c.fillRect(flag - 0.5, detail - 2, 1, tall + 4)
    c.globalAlpha = 1
    c.beginPath()
    c.moveTo(flag - 0.5, foot - 11)
    c.lineTo(flag + 8, foot - 5.5)
    c.lineTo(flag - 0.5, foot)
    c.fill()
    const at = x(now)
    c.fillRect(at - 0.75, detail - 4, 1.5, tall + 8)
    c.beginPath()
    c.arc(at, detail - 4, 3.5, 0, 7)
    c.fill()
    return more
  }, canvas)

  // Opening a section brings it into the zoomed view with room on each side.
  useEffect(() => {
    if (!loop || loop === chosen.current) return
    const v = clampView()
    const length = loop[1] - loop[0]
    if (
      loop[0] < v.start ||
      loop[1] > v.start + v.seconds ||
      length > v.seconds * 0.9
    ) {
      v.seconds = Math.max(v.seconds, length * 1.5)
      v.start = (loop[0] + loop[1]) / 2 - v.seconds / 2
      clampView()
      redraw.current()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loop?.[0], loop?.[1]])

  useEffect(() => {
    const element = canvas.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const v = clampView()
      const width = element.clientWidth
      if (e.ctrlKey || e.metaKey) {
        const at = v.start + (e.offsetX / width) * v.seconds
        v.seconds *= Math.exp(e.deltaY * 0.01)
        v.seconds = Math.max(3, Math.min(duration, v.seconds))
        v.start = at - (e.offsetX / width) * v.seconds
      } else {
        v.follow = false
        const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
        v.start += (by / width) * v.seconds
      }
      clampView()
      track()
      redraw.current()
    }
    element.addEventListener("wheel", wheel, { passive: false })
    return () => element.removeEventListener("wheel", wheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duration])

  const place = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    const v = clampView()
    const x = e.clientX - r.x
    return {
      x,
      y: e.clientY - r.y,
      width: r.width,
      time: Math.max(
        0,
        Math.min(duration, v.start + (x / r.width) * v.seconds)
      ),
      whole: Math.max(0, Math.min(duration, (x / r.width) * duration)),
    }
  }
  const edge = (p: ReturnType<typeof place>) => {
    if (!loop || p.y < MAP + LANE - 4) return
    const v = view.current
    const near = (t: number) =>
      Math.abs(((t - v.start) / v.seconds) * p.width - p.x)
    const [a, b] = [near(loop[0]), near(loop[1])]
    if (Math.min(a, b) > 8) return
    return a < b ? "start" : "end"
  }
  const pan = (time: number) => {
    const v = view.current
    v.start = time - v.seconds / 2
    clampView()
    redraw.current()
  }

  const finish = () => {
    const d = drag.current
    let range = draft.current
    drag.current = null
    draft.current = null
    if (!d) return
    const v = clampView()
    const share = pointer.current / canvas.current!.clientWidth
    const inside = (t: number) => Math.max(0, Math.min(duration, t))
    const time = inside(v.start + share * v.seconds)
    v.follow = true
    // A handle pushed too far stops at the shortest passage there can be.
    if (range && range[1] - range[0] < 0.3 && d.kind !== "select" && loop)
      range =
        d.kind === "start"
          ? [Math.max(0, loop[1] - 0.3), loop[1]]
          : [loop[0], Math.min(duration, loop[0] + 0.3)]
    if (range && range[1] - range[0] >= 0.29) {
      chosen.current = range
      player.setLoop(range)
    } else if (d.kind === "map") player.cue(inside(share * duration))
    else if (d.kind === "scrub") {
      player.cue(time)
      if (d.resume) void player.play()
    } else if (!d.moved) {
      // Clicking away from a selection drops it, but only with the tool
      // that made it. Scrubbing never loses your passage.
      const away = loop && (time < loop[0] || time > loop[1])
      if (d.kind === "select" && away) player.setLoop(null)
      player.cue(time)
    }
    redraw.current()
  }

  return (
    <canvas
      ref={canvas}
      className="wave"
      tabIndex={0}
      role="slider"
      aria-label={
        "Recording. Click to set where playback starts. Drag to " +
        (tool === "scrub" ? "scrub." : "choose a passage.")
      }
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(player.time)}
      aria-valuetext={clock(player.time)}
      onPointerDown={(e) => {
        if (e.button) return
        e.currentTarget.setPointerCapture(e.pointerId)
        const p = place(e)
        const { x } = p
        pointer.current = x
        if (p.y < MAP) {
          drag.current = { kind: "map", x, moved: false }
          return pan(p.whole)
        }
        const side = edge(p)
        if (side && loop) {
          const v = view.current
          const at = loop[side === "start" ? 0 : 1]
          drag.current = {
            kind: side,
            other: side === "start" ? loop[1] : loop[0],
            grab: x - ((at - v.start) / v.seconds) * p.width,
            x,
            moved: false,
          }
          return
        }
        if (p.y < MAP + LANE - 3) {
          const hit = recording.sections.find(
            (s) => p.time >= s.start && p.time <= s.end
          )
          if (hit) return onOpen(hit.id)
        }
        if (tool === "select" || e.shiftKey)
          drag.current = { kind: "select", from: p.time, x, moved: false }
        else {
          drag.current = {
            kind: "scrub",
            resume: player.playing,
            x,
            moved: false,
          }
          player.pause()
          player.seek(p.time)
        }
      }}
      onPointerMove={(e) => {
        const p = place(e)
        const d = drag.current
        if (!d) {
          e.currentTarget.style.cursor =
            p.y < MAP
              ? "grab"
              : edge(p)
                ? "ew-resize"
                : p.y < MAP + LANE - 3
                  ? "pointer"
                  : tool === "select" || e.shiftKey
                    ? "text"
                    : "default"
          return
        }
        // The button came up somewhere we never heard about. Let go.
        if (!(e.buttons & 1)) return finish()
        pointer.current = p.x
        if (!d.moved && Math.abs(p.x - d.x) < (d.kind === "select" ? 5 : 2))
          return
        d.moved = true
        if (d.kind === "map") return pan(p.whole)
        track()
        redraw.current()
      }}
      onPointerUp={(e) => {
        pointer.current = place(e).x
        track()
        finish()
      }}
      onLostPointerCapture={finish}
      onPointerCancel={() => {
        const d = drag.current
        if (d?.kind === "scrub" && d.resume) void player.play()
        drag.current = null
        draft.current = null
        redraw.current()
      }}
    />
  )
}
