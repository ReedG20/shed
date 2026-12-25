import type { PracticeDay, PracticeLog } from "./types.ts"

/** Five minutes of real activity keeps a streak alive. */
export const STREAK_SECONDS = 300

/** Local calendar day. Late sessions belong to the evening they started. */
export function dayKey(date: Date) {
  const d = new Date(date.getTime() - 4 * 3600_000)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-")
}
export function shiftDay(key: string, days: number) {
  const [y, m, d] = key.split("-").map(Number)
  const date = new Date(y, m - 1, d + days, 12)
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-")
}

export const emptyDay = (): PracticeDay => ({
  active: 0,
  practice: 0,
  loops: 0,
  sections: {},
})
export const counts = (day?: PracticeDay) =>
  (day?.active ?? 0) >= STREAK_SECONDS

export function streak(log: PracticeLog, today: string) {
  let current = 0
  // An unfinished today never breaks yesterday's streak.
  let day = counts(log.days[today]) ? today : shiftDay(today, -1)
  while (counts(log.days[day])) {
    current++
    day = shiftDay(day, -1)
  }
  let best = 0,
    run = 0,
    last = ""
  for (const key of Object.keys(log.days).sort()) {
    if (!counts(log.days[key])) continue
    run = last && shiftDay(last, 1) === key ? run + 1 : 1
    best = Math.max(best, run)
    last = key
  }
  return { current, best, today: counts(log.days[today]) }
}

export type Signals = {
  now: number
  playing: boolean
  looping: boolean
  /** Last pointer, key or wheel event in the app. */
  input: number
  /** Last key struck on a connected piano. */
  midi: number
  /** When a loop or slowed-down playback last sounded. */
  drilled: number
  focused: boolean
}

const TRYING = 75_000 // hands on the piano after hearing a phrase
const IDLE = 60_000
const AWAY = 12 * 60_000 // a loop left running in an empty room

/**
 * Practice is drilling a passage, playing a connected piano, or the quiet
 * minute after a loop when your hands are on the keys instead of the mouse.
 */
export function classify(s: Signals): "practice" | "active" | "idle" {
  const touched = Math.max(s.input, s.midi)
  if (s.now - touched > AWAY) return "idle"
  if (s.now - s.midi < 20_000) return "practice"
  if (s.playing && s.looping) return "practice"
  if (!s.playing && s.drilled && s.now - s.drilled < TRYING) return "practice"
  if (s.playing) return "active"
  return s.focused && s.now - s.input < IDLE ? "active" : "idle"
}

export function duration(seconds: number) {
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return minutes + "m"
  return (
    Math.floor(minutes / 60) +
    "h" +
    (minutes % 60 ? " " + (minutes % 60) + "m" : "")
  )
}
