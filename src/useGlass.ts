import { useLayoutEffect, type RefObject } from "react"
import { useDark } from "./settings"

// The page has a hole cut in it so the AppKit glass behind can show through.
function opening(rect: DOMRect, radius: number, parent: DOMRect) {
  const x = rect.x - parent.x
  const y = rect.y - parent.y
  const w = rect.width - 2 * radius
  const h = rect.height - 2 * radius
  const arc = "a" + radius + " " + radius + " 0 0 1 "
  return `path(evenodd, "M0 0 H${parent.width} V${parent.height} H0 Z
    M${x + radius} ${y} h${w} ${arc}${radius} ${radius}
    v${h} ${arc}-${radius} ${radius} h${-w} ${arc}-${radius} -${radius}
    v${-h} ${arc}${radius} -${radius} Z")`.replaceAll("\n", " ")
}

export function useGlass(ref: RefObject<HTMLElement | null>) {
  const dark = useDark()
  useLayoutEffect(() => {
    const element = ref.current
    const main = document.querySelector("main")
    if (!element || !main) return
    const root = document.documentElement
    let revision = 0
    let last = ""
    const clear = () => {
      revision++
      delete root.dataset.glass
      root.style.removeProperty("--glass-opening")
      void window.shed.glass(null)
    }
    const update = () => {
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const radius = Math.min(
        parseFloat(getComputedStyle(element).borderRadius),
        rect.height / 2
      )
      const path = opening(rect, radius, main.getBoundingClientRect())
      if (last === path) return
      last = path
      const token = ++revision
      const { x, y, width, height } = rect
      const apply = () => {
        root.style.setProperty("--glass-opening", path)
        root.dataset.glass = "menu"
      }
      if (root.dataset.glass) apply()
      void window.shed
        .glass({ x, y, width, height, radius, dark })
        .then((shown) => {
          if (token !== revision) return
          if (!shown) clear()
          else if (!root.dataset.glass) apply()
        }, clear)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    observer.observe(main)
    return () => {
      observer.disconnect()
      clear()
    }
  }, [ref, dark])
}
