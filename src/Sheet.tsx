import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { tint, useFrame } from "./canvas"
import { toTime, type Grid, type Score } from "./lib/score"
import type { Note, Overlay } from "./lib/types"
import { player } from "./player"
import { useDark } from "./settings"
import { engraveSvg } from "./verovio"

type Mark = {
  id: string
  colour: string
  boxes: { x: number; y: number; w: number; h: number }[]
  label?: { text: string; x: number; y: number; w: number }
  roles: { x: number; y: number; text: string }[]
}

type System = { x: number; right: number; top: number; bottom: number }
/** Where the music is on the page at a moment, in order of time. */
type Stop = { time: number; x: number; system: System }

/** Follow the noteheads, and the barlines where a hand rests. */
function timeline(
  root: HTMLElement,
  notes: Note[],
  score: Score & { grid: Grid }
) {
  const heads = new Map<string, Element>()
  for (const el of root.querySelectorAll(".note"))
    if (!heads.has(el.id)) heads.set(el.id, el)
  const origin = root.getBoundingClientRect()
  const systems = new Map<Element, System>()
  for (const el of root.querySelectorAll(".system")) {
    const lines = [...el.querySelectorAll(".staff > path")].map((p) =>
      p.getBoundingClientRect()
    )
    if (!lines.length) continue
    systems.set(el, {
      x: Math.min(...lines.map((r) => r.left)) - origin.x,
      right: Math.max(...lines.map((r) => r.right)) - origin.x,
      top: Math.min(...lines.map((r) => r.top)) - origin.y,
      bottom: Math.max(...lines.map((r) => r.bottom)) - origin.y,
    })
  }
  const order = [...systems.values()]
  const stops: Stop[] = []
  const add = (time: number, x: number, system: System) => {
    const last = stops.at(-1)
    // Hands snapped to different rhythms must not make the playhead go back.
    if (last) {
      const by = order.indexOf(system) - order.indexOf(last.system)
      if (by < 0 || (!by && x < last.x)) return
    }
    stops.push({ time, x, system })
  }
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    const el = heads.get(n.id)
    const system = el && systems.get(el.closest(".system")!)
    if (!system) continue
    const r = (el.querySelector(".notehead") ?? el).getBoundingClientRect()
    add(n.start, r.x + r.width / 2 - origin.x, system)
  }
  const { beats, meter, origin: first } = score.grid
  const started = new Set<System>()
  const bars = [...root.querySelectorAll(".measure")].flatMap((el, i) => {
    const system = systems.get(el.closest(".system")!)
    if (!system) return []
    const time = toTime(beats, first + (i + 1) * meter)
    const lines = [...el.querySelectorAll(".staff > path")]
    const x =
      Math.max(...lines.map((p) => p.getBoundingClientRect().right)) - origin.x
    // A line that opens with a rest is already the line being played.
    const opens = !started.has(system)
    started.add(system)
    const start = toTime(beats, first + i * meter)
    const played = (t: number) => stops.some((s) => Math.abs(s.time - t) < 0.15)
    return [
      ...(opens && !played(start)
        ? [{ time: start, x: system.x, system }]
        : []),
      ...(played(time) ? [] : [{ time, x, system }]),
    ]
  })
  const all = [...stops, ...bars].sort((a, b) => a.time - b.time)
  stops.length = 0
  for (const s of all) add(s.time, s.x, s.system)
  return stops
}

function locate(stops: Stop[], time: number) {
  if (!stops.length) return
  const next = stops.findIndex((s) => s.time > time)
  if (next === 0) return stops[0]
  const a = stops.at(next < 0 ? -1 : next - 1)!
  if (next < 0) return a
  const b = stops[next]
  // A line ends at its own right edge, not halfway to the next one.
  const to = b.system === a.system ? b.x : a.system.right
  const share = (time - a.time) / (b.time - a.time)
  return { ...a, x: a.x + (to - a.x) * share }
}

export function Sheet({
  score,
  notes,
  overlays,
  focus,
  selection,
  lit,
  onSelect,
  onFocus,
  onMenu,
}: {
  score: Score & { grid: Grid }
  notes: Note[]
  overlays: Overlay[]
  focus?: string
  selection: ReadonlySet<string>
  lit?: ReadonlySet<string>
  onSelect: (ids: string[], add?: boolean) => void
  onFocus: (id?: string) => void
  onMenu: () => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const page = useRef<HTMLDivElement>(null)
  const sounding = useRef<Element[]>([])
  const playhead = useRef<HTMLDivElement>(null)
  const stops = useRef<Stop[]>([])
  const [width, setWidth] = useState(0)
  const [svg, setSvg] = useState<{ html: string; key: number } | null>(null)
  const [failure, setFailure] = useState("")
  const [marks, setMarks] = useState<Mark[]>([])
  const dark = useDark()

  useLayoutEffect(() => {
    const element = scroller.current!
    let timer = 0
    const measure = () => {
      clearTimeout(timer)
      timer = window.setTimeout(
        () => setWidth(Math.min(1100, element.clientWidth - 48)),
        width ? 120 : 0
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [width])

  useEffect(() => {
    if (width < 100) return
    let stale = false
    engraveSvg(score.xml, { width, scale: 42 })
      .then((pages) => {
        if (stale) return
        setFailure("")
        setSvg({ html: pages.join(""), key: Date.now() })
      })
      .catch((e: Error) => !stale && setFailure(e.message))
    return () => {
      stale = true
    }
  }, [score.xml, width])

  const elements = (id: string) =>
    page.current
      ? [
          ...page.current.querySelectorAll<SVGGElement>(
            `[id="${id}"],[id^="${id}-t"]`
          ),
        ]
      : []
  const shown = focus ? overlays.filter((o) => o.id === focus) : overlays
  // Effects should follow what is drawn, not the identity of the arrays.
  const signature = JSON.stringify([
    shown,
    [...selection],
    [...(lit ?? [])],
    dark,
  ])

  useLayoutEffect(() => {
    if (page.current && svg)
      stops.current = timeline(page.current, notes, score)
    // The engraving is what moves things, and it follows the score.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svg])
  useLayoutEffect(() => {
    const root = page.current
    if (!root || !svg) return
    const origin = root.getBoundingClientRect()
    for (const el of root.querySelectorAll<SVGGElement>("[data-tinted]")) {
      el.style.removeProperty("color")
      el.removeAttribute("data-tinted")
    }
    const paint = (id: string, colour: string) => {
      for (const el of elements(id)) {
        el.style.color = colour
        el.setAttribute("data-tinted", "")
      }
    }
    const result: Mark[] = []
    const symbols = [...root.querySelectorAll(".harm")].map((el) =>
      el.getBoundingClientRect()
    )
    const ranges = (o: Overlay) =>
      // A single moment has no notes of its own. It is marked by place below.
      o.range && o.range[0] === o.range[1]
        ? []
        : o.range
          ? notes
              .filter(
                (n) => n.start >= o.range![0] - 0.03 && n.start < o.range![1]
              )
              .map((n) => n.id)
          : o.notes
    for (const o of shown) {
      const colour = tint(o.tint, dark)
      if (!o.range) for (const id of o.notes) paint(id, colour)
      // One box per system, so a mark can run over a line break.
      const systems = new Map<Element | null, DOMRect[]>()
      const roles: Mark["roles"] = []
      for (const id of ranges(o))
        for (const [i, el] of elements(id).entries()) {
          const head = el.querySelector(".notehead") ?? el
          const rect = head.getBoundingClientRect()
          const system = el.closest(".system")
          systems.set(system, [...(systems.get(system) ?? []), rect])
          const text = o.noteLabels?.[id]
          if (text && !i)
            roles.push({
              x: rect.right - origin.x + 3,
              y: rect.y - origin.y + rect.height / 2 + 3.5,
              text,
            })
        }
      const boxes = [...systems.values()].map((rects) => {
        const x = Math.min(...rects.map((r) => r.left)) - origin.x - 6
        const y = Math.min(...rects.map((r) => r.top)) - origin.y - 6
        return {
          x,
          y,
          w: Math.max(...rects.map((r) => r.right)) - origin.x + 6 - x,
          h: Math.max(...rects.map((r) => r.bottom)) - origin.y + 6 - y,
        }
      })
      if (!boxes.length) {
        // One moment, a rest, or a note the engraving left out: mark the place.
        const ids = new Set(o.notes)
        const from = o.range?.[0] ?? notes.find((n) => ids.has(n.id))?.start
        const at = from !== undefined && locate(stops.current, from)
        if (!at) continue
        const { top, bottom } = at.system
        boxes.push({ x: at.x - 9, y: top - 8, w: 18, h: bottom - top + 16 })
      }
      const w = o.label.length * 6.3 + 18
      const x = Math.max(0, Math.min(origin.width - w, boxes[0].x))
      const taken = [
        ...symbols.map((r) => ({
          x: r.left - origin.x,
          y: r.top - origin.y,
          w: r.width,
          h: r.height,
        })),
        ...result.flatMap(({ label: l }) => (l ? [{ ...l, h: 21 }] : [])),
      ]
      const free = (y: number) =>
        y > 0 &&
        !taken.some(
          (k) =>
            k.x < x + w + 4 &&
            k.x + k.w + 4 > x &&
            k.y < y + 23 &&
            k.y + k.h > y - 2
        )
      // Above the notes when there is room, otherwise the first gap below.
      const under = boxes[0].y + boxes[0].h + 5
      const y =
        [boxes[0].y - 25, ...[0, 1, 2, 3, 4].map((n) => under + n * 24)].find(
          free
        ) ?? under
      result.push({
        id: o.id,
        colour,
        boxes,
        roles,
        label: { text: o.label, x, y, w },
      })
    }
    for (const id of lit ?? []) paint(id, tint("blue", dark))
    for (const id of selection) paint(id, tint("blue", dark))
    setMarks(result)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [svg, signature])

  // Bring a mark into view when it is opened from the chat.
  useEffect(() => {
    const y = focus && marks.find((m) => m.id === focus)?.boxes[0]?.y
    const element = scroller.current
    if (!element || !y) return
    if (
      y < element.scrollTop + 40 ||
      y > element.scrollTop + element.clientHeight - 120
    )
      element.scrollTo({ top: Math.max(0, y - 90), behavior: "smooth" })
  }, [focus, marks])

  const system = useRef<System | null>(null)
  const seen = useRef(0)
  useFrame(() => {
    for (const el of sounding.current) el.classList.remove("sounding")
    const now = player.time
    const active = notes.filter(
      (n) => now >= n.start - 0.02 && now < Math.max(n.end, n.start + 0.12)
    )
    sounding.current = active.flatMap((n) => elements(n.id).slice(0, 1))
    for (const el of sounding.current) el.classList.add("sounding")
    // Clicking a note rests just before it, which is still that note.
    const at = locate(stops.current, now + 0.03)
    const line = playhead.current
    if (!line) return
    line.hidden = !at
    if (!at) return
    const { top, bottom } = at.system
    line.style.height = bottom - top + 28 + "px"
    line.style.transform = `translate(${at.x}px, ${top - 14}px)`
    const moved = !player.playing && Math.abs(now - seen.current) > 0.01
    seen.current = now
    if ((player.playing || moved) && at.system !== system.current) {
      system.current = at.system
      const view = scroller.current!
      if (
        top - 40 < view.scrollTop ||
        bottom + 20 > view.scrollTop + view.clientHeight
      )
        view.scrollTo({ top: Math.max(0, top - 60), behavior: "smooth" })
    }
  }, scroller)

  return (
    <div className="sheet scroll-fade" ref={scroller}>
      {failure && <p className="hint">{failure}</p>}
      <div
        className="sheet-page"
        style={{ width: width || undefined }}
        ref={page}
        onContextMenu={(e) => {
          e.preventDefault()
          if (selection.size) onMenu()
        }}
        onClick={(e) => {
          const target = e.target as Element
          const id = target.closest(".note")?.id.replace(/-t\d+$/, "")
          const found = notes.find((n) => n.id === id)
          if (!found) {
            onSelect([])
            onFocus()
            return
          }
          onSelect([found.id], e.shiftKey || e.metaKey)
          if (!player.playing || !(e.shiftKey || e.metaKey))
            player.cueNote(found)
        }}
      >
        <svg className="sheet-marks" aria-hidden>
          {marks.map((m) =>
            m.boxes.map((b, i) => (
              <rect
                key={m.id + i}
                {...{ x: b.x, y: b.y, width: b.w, height: b.h }}
                rx={8}
                fill={m.colour}
                fillOpacity={dark ? 0.2 : 0.13}
              />
            ))
          )}
        </svg>
        {svg && (
          <div
            key={svg.key}
            className="engraving"
            dangerouslySetInnerHTML={{ __html: svg.html }}
          />
        )}
        <div className="sheet-playhead" ref={playhead} aria-hidden hidden />
        {marks.map((m) => (
          <div key={m.id} style={{ "--tint": m.colour } as React.CSSProperties}>
            {m.label && (
              <button
                className="mark-chip"
                style={{ left: m.label.x, top: m.label.y }}
                onClick={(e) => {
                  e.stopPropagation()
                  onFocus(focus === m.id ? undefined : m.id)
                }}
              >
                {m.label.text}
              </button>
            )}
            {m.roles.map((r, i) => (
              <span key={i} className="role" style={{ left: r.x, top: r.y }}>
                {r.text}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
