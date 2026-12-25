import { useSyncExternalStore } from "react"

/** A connected MIDI keyboard: which keys are down, and when one last was. */
let held: ReadonlySet<number> = new Set()
let device = ""
let sustain = false
const sounding = new Set<number>()
const down = new Set<number>()
const listeners = new Set<() => void>()
export const piano = {
  last: 0,
  get held() {
    return held
  },
}

function publish() {
  held = new Set(sounding)
  listeners.forEach((f) => f())
}
function receive(event: MIDIMessageEvent) {
  const [status, a, b] = event.data ?? []
  const kind = status & 0xf0
  if (kind === 0x90 && b > 0) {
    down.add(a)
    sounding.add(a)
    piano.last = Date.now()
  } else if (kind === 0x80 || kind === 0x90) {
    down.delete(a)
    if (!sustain) sounding.delete(a)
  } else if (kind === 0xb0 && a === 64) {
    sustain = b >= 64
    if (!sustain) for (const p of sounding) if (!down.has(p)) sounding.delete(p)
  } else return
  publish()
}
export async function connectPiano() {
  try {
    const access = await navigator.requestMIDIAccess()
    const attach = () => {
      const inputs = [...access.inputs.values()].filter(
        (i) => i.state === "connected"
      )
      for (const input of inputs) input.onmidimessage = receive
      device = inputs[0]?.name ?? ""
      if (!inputs.length) {
        down.clear()
        sounding.clear()
      }
      publish()
    }
    access.onstatechange = attach
    attach()
  } catch {
    // No MIDI access. Everything else works without it.
  }
}
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => listeners.delete(f)
}
export const useHeldKeys = () => useSyncExternalStore(subscribe, () => held)
export const usePianoName = () => useSyncExternalStore(subscribe, () => device)
