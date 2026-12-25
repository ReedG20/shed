import { useEffect, useLayoutEffect, useRef, type RefObject } from "react"
import type { Tint } from "./lib/types"
import { player } from "./player"

/** Canvas cannot read light-dark(), so the drawn colours live here. */
export const tints: Record<Tint, [light: string, dark: string]> = {
  blue: ["#0863be", "#7abdff"],
  violet: ["#7641bc", "#d0a4ff"],
  amber: ["#ad5b08", "#fbb169"],
  green: ["#097652", "#67dcb2"],
  pink: ["#a13764", "#f398bf"],
}
export const tint = (name: Tint, dark: boolean) => tints[name][dark ? 1 : 0]
export const ink = (dark: boolean, alpha = 1) =>
  dark ? `rgb(255 255 255 / ${alpha})` : `rgb(0 0 0 / ${alpha})`
export const font = (size: number, weight = 500) =>
  `${weight} ${size}px system-ui, -apple-system, sans-serif`

/** Match the backing store to the screen, and return a context in CSS pixels. */
export function fit(canvas: HTMLCanvasElement) {
  const scale = window.devicePixelRatio || 1
  const { clientWidth: width, clientHeight: height } = canvas
  const [w, h] = [Math.round(width * scale), Math.round(height * scale)]
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const context = canvas.getContext("2d")!
  context.setTransform(scale, 0, 0, scale, 0, 0)
  context.clearRect(0, 0, width, height)
  return { context, width, height }
}

/**
 * Draw after every render, on resize, on player changes, and on every frame
 * while the music plays. A still window costs nothing.
 */
export function useFrame(
  draw: () => boolean | void,
  element: RefObject<HTMLElement | null>
) {
  const latest = useRef(draw)
  const frame = useRef(0)
  const request = useRef(() => {})
  useLayoutEffect(() => {
    latest.current = draw
    request.current()
  })
  useEffect(() => {
    const run = () => {
      frame.current = 0
      const more = latest.current()
      if (player.playing || more) ask()
    }
    const ask = () => {
      if (!frame.current) frame.current = requestAnimationFrame(run)
    }
    request.current = ask
    ask()
    const off = player.subscribe(ask)
    const observer = new ResizeObserver(ask)
    if (element.current) observer.observe(element.current)
    return () => {
      off()
      observer.disconnect()
      cancelAnimationFrame(frame.current)
      frame.current = 0
    }
  }, [element])
  return request
}
