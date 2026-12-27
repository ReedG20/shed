import { useRef } from "react"

/** Drag, or use the arrow keys, to resize the pane after it. */
export function Divider({
  axis,
  label,
  value,
  min,
  max,
  initial,
  change,
}: {
  axis: "vertical" | "horizontal"
  label: string
  value: number
  min: number
  max: number
  initial: number
  change: (n: number) => void
}) {
  const vertical = axis === "vertical"
  const drag = useRef<{ start: number; size: number } | null>(null)
  const set = (n: number) => change(Math.round(Math.max(min, Math.min(max, n))))
  return (
    <div
      role="separator"
      aria-label={label}
      title={label + " · Double-click to reset"}
      aria-orientation={axis}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { start: vertical ? e.clientX : e.clientY, size: value }
      }}
      onPointerMove={(e) => {
        if (!(e.buttons & 1)) drag.current = null
        const d = drag.current
        if (d) set(d.size + d.start - (vertical ? e.clientX : e.clientY))
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onLostPointerCapture={() => (drag.current = null)}
      onDoubleClick={() => set(initial)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 10
        if (e.key === (vertical ? "ArrowLeft" : "ArrowUp")) set(value + step)
        else if (e.key === (vertical ? "ArrowRight" : "ArrowDown"))
          set(value - step)
        else if (e.key === "Enter") set(initial)
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    />
  )
}
