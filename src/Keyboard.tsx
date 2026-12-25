import { useRef } from "react"
import { fit, font, ink, tint, useFrame } from "./canvas"
import { isBlack, layout } from "./lib/keys"
import type { Note, Overlay } from "./lib/types"
import { useHeldKeys } from "./piano"
import { player } from "./player"
import { useDark } from "./settings"
import { synth } from "./synth"

/** A piano that shows what the recording is playing, and what you are. */
export function Keyboard({
  notes,
  range,
  transpose,
  overlays,
  selection,
  gutter = 0,
}: {
  notes: Note[]
  range: [number, number]
  transpose: number
  overlays: Overlay[]
  selection: ReadonlySet<string>
  gutter?: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const dark = useDark()
  const held = useHeldKeys()
  const colour = new Map<string, string>()
  for (const o of overlays)
    for (const id of o.notes)
      if (!colour.has(id)) colour.set(id, tint(o.tint, dark))

  useFrame(() => {
    if (!canvas.current) return
    const { context: c, width, height } = fit(canvas.current)
    const keys = layout(range[0], range[1], width - gutter)
    const now = player.time + (player.playing ? 0 : 0.06)
    const lit = new Map<number, string>()
    const still = !player.playing && selection.size > 0
    for (const n of notes)
      if (
        still
          ? selection.has(n.id)
          : now >= n.start - 0.01 && now < Math.max(n.end, n.start + 0.09)
      )
        lit.set(n.pitch + transpose, colour.get(n.id) ?? tint("blue", dark))
    c.translate(gutter, 0)
    const blackHeight = height * 0.62
    for (const black of [false, true])
      for (let p = keys.low; p <= keys.high; p++) {
        if (isBlack(p) !== black) continue
        const { x, width: w } = keys.at(p)
        const h = black ? blackHeight : height
        c.beginPath()
        c.roundRect(x + 0.5, -4, w - 1, h + 3, black ? 3 : 4)
        const on = lit.get(p)
        const mine = held.has(p)
        c.fillStyle = black
          ? dark
            ? "#161616"
            : "#3b3b3d"
          : dark
            ? "#4b4b4d"
            : "#ffffff"
        c.fill()
        if (on || mine) {
          c.fillStyle = on ?? tint("green", dark)
          c.globalAlpha = on ? (black || dark ? 1 : 0.86) : 0.55
          c.fill()
          c.globalAlpha = 1
        }
        if (on && mine) {
          c.strokeStyle = tint("green", dark)
          c.lineWidth = 2.5
          c.stroke()
        } else if (!black) {
          c.strokeStyle = ink(dark, dark ? 0.12 : 0.1)
          c.lineWidth = 0.5
          c.stroke()
        }
        if (!black && p % 12 === 0 && w > 11) {
          c.fillStyle =
            on && !dark ? "#ffffffcc" : on ? "#00000099" : ink(dark, 0.38)
          c.font = font(9, 500)
          c.textAlign = "center"
          c.fillText("C" + (p / 12 - 1), x + w / 2, height - 7)
        }
      }
  }, canvas)

  return (
    <canvas
      ref={canvas}
      className="keyboard"
      role="img"
      aria-label="Piano keyboard. Lit keys are sounding."
      onPointerDown={async (e) => {
        const box = e.currentTarget.getBoundingClientRect()
        const keys = layout(range[0], range[1], box.width - gutter)
        const x = e.clientX - box.x - gutter
        const upper = e.clientY - box.y < box.height * 0.62
        let hit: number | undefined
        for (let p = keys.low; p <= keys.high; p++) {
          const k = keys.at(p)
          if (x >= k.x && x < k.x + k.width && (!k.black || upper))
            if (hit === undefined || k.black) hit = p
        }
        if (hit === undefined) return
        await synth.load()
        synth.resume()
        synth.play(hit, 78, synth.now, 0.7)
      }}
    />
  )
}
