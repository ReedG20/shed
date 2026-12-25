import { classify, dayKey, emptyDay } from "./lib/practice"
import type { PracticeLog } from "./lib/types"
import { piano } from "./piano"
import { player } from "./player"

let input = Date.now()
let pending = emptyDay()
let pendingDay = ""
let section: string | undefined
let publish: (log: PracticeLog) => void = () => {}

const touch = () => (input = Date.now())
export const setPracticeSection = (id?: string) => (section = id)

function credit(seconds: number, loops: number) {
  if (!section) return
  const s = (pending.sections[section] ??= { seconds: 0, loops: 0 })
  s.seconds += seconds
  s.loops += loops
}
export function countLoop() {
  pending.loops++
  credit(0, 1)
}
async function flush() {
  if (!pendingDay || (!pending.active && !pending.loops)) return
  const [day, change] = [pendingDay, pending]
  pending = emptyDay()
  publish(await window.shed.practiced(day, change))
}

/** Sample once a second. A sleeping Mac skips samples instead of adding hours. */
export function trackPractice(update: (log: PracticeLog) => void) {
  publish = update
  for (const name of ["pointerdown", "pointermove", "keydown", "wheel"])
    window.addEventListener(name, touch, { capture: true, passive: true })
  let ticks = 0
  const timer = setInterval(() => {
    const now = Date.now()
    const day = dayKey(new Date(now))
    if (day !== pendingDay) {
      void flush()
      pendingDay = day
    }
    const state = classify({
      now,
      playing: player.playing,
      looping: player.inside && player.looping,
      input,
      midi: piano.last,
      drilled: player.drilled,
      focused: document.hasFocus(),
    })
    if (state !== "idle") pending.active++
    if (state === "practice") {
      pending.practice++
      credit(1, 0)
    }
    if (++ticks % 10 === 0) void flush()
  }, 1000)
  const leave = () => void flush()
  window.addEventListener("pagehide", leave)
  return () => {
    clearInterval(timer)
    window.removeEventListener("pagehide", leave)
    for (const name of ["pointerdown", "pointermove", "keydown", "wheel"])
      window.removeEventListener(name, touch, { capture: true })
  }
}
