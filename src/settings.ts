import { useSyncExternalStore } from "react"
import type { ModelId } from "./lib/types"

/** Preferences live in localStorage, which both windows share. */
const defaults = {
  theme: "system" as "system" | "light" | "dark",
  model: "transkun" as ModelId,
  claude: "default",
  effort: "",
  goal: 20,
  view: "across" as "across" | "falling" | "sheet",
  /** Pausing goes back to the start marker, as in Ableton Live. */
  rewind: false,
  sidebar: true,
  chat: true,
  chatWidth: 384,
  waveHeight: 176,
}
export type Settings = typeof defaults
let cache: Settings | undefined
const listeners = new Set<() => void>()

function read(): Settings {
  const result: Record<string, unknown> = { ...defaults }
  for (const key of Object.keys(defaults)) {
    const saved = localStorage.getItem(key)
    if (saved == null) continue
    const initial = defaults[key as keyof Settings]
    result[key] =
      typeof initial === "number"
        ? Number(saved) || initial
        : typeof initial === "boolean"
          ? saved === "true"
          : saved
  }
  return result as Settings
}
export const settings = () => (cache ??= read())
function changed() {
  cache = undefined
  applyTheme()
  listeners.forEach((f) => f())
}
export function set<K extends keyof Settings>(key: K, value: Settings[K]) {
  localStorage.setItem(key, String(value))
  changed()
}
window.addEventListener("storage", changed)

const dark = matchMedia("(prefers-color-scheme: dark)")
export function applyTheme() {
  const { theme } = settings()
  const root = document.documentElement
  root.dataset.appearance = theme
  root.dataset.theme =
    theme === "system" ? (dark.matches ? "dark" : "light") : theme
}
dark.addEventListener("change", changed)

export function useSettings() {
  return useSyncExternalStore((f) => {
    listeners.add(f)
    return () => listeners.delete(f)
  }, settings)
}
export function useDark() {
  useSettings()
  return document.documentElement.dataset.theme === "dark"
}
