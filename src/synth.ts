import type { Note } from "./lib/types"

// Salamander Grand, sampled every minor third. Neighbours are re-pitched.
const SAMPLES: [string, number][] = []
for (let octave = 0; octave < 8; octave++)
  for (const [name, step] of [
    ["C", 0],
    ["Ds", 3],
    ["Fs", 6],
    ["A", 9],
  ] as const) {
    const pitch = 12 * (octave + 1) + step
    if (pitch >= 21 && pitch <= 108) SAMPLES.push([name + octave, pitch])
  }

type Voice = { source: AudioBufferSourceNode; gain: GainNode }

class Synth {
  private context?: AudioContext
  private output?: GainNode
  private buffers = new Map<number, AudioBuffer>()
  private loading?: Promise<void>
  private voices = new Set<Voice>()

  get now() {
    return this.context?.currentTime ?? 0
  }
  /** Load on first use. Resolves at once afterwards. */
  load() {
    this.loading ??= (async () => {
      const context = (this.context = new AudioContext())
      this.output = context.createGain()
      const limiter = context.createDynamicsCompressor()
      limiter.threshold.value = -12
      limiter.ratio.value = 6
      this.output.connect(limiter).connect(context.destination)
      await Promise.all(
        SAMPLES.map(async ([name, pitch]) => {
          const file = await fetch("./piano/" + name + ".mp3")
          if (!file.ok) throw Error("Missing piano sample " + name)
          this.buffers.set(
            pitch,
            await context.decodeAudioData(await file.arrayBuffer())
          )
        })
      )
    })()
    return this.loading
  }
  resume() {
    if (this.context?.state === "suspended") void this.context.resume()
  }
  set volume(value: number) {
    if (this.output) this.output.gain.value = value
  }
  play(pitch: number, velocity: number, at: number, length: number) {
    const { context, output } = this
    if (!context || !output || pitch < 15 || pitch > 114) return
    let nearest = 60
    for (const p of this.buffers.keys())
      if (Math.abs(p - pitch) < Math.abs(nearest - pitch)) nearest = p
    const buffer = this.buffers.get(nearest)
    if (!buffer) return
    const source = context.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = 2 ** ((pitch - nearest) / 12)
    const gain = context.createGain()
    const start = Math.max(context.currentTime, at)
    const end = Math.max(start + 0.08, at + length)
    const level = (velocity / 127) ** 1.5 * 0.85
    gain.gain.setValueAtTime(level, start)
    gain.gain.setValueAtTime(level, end)
    gain.gain.exponentialRampToValueAtTime(0.0008, end + 0.28)
    source.connect(gain).connect(output)
    source.start(start)
    source.stop(end + 0.3)
    const voice = { source, gain }
    this.voices.add(voice)
    source.onended = () => this.voices.delete(voice)
  }
  click(at: number, strong: boolean) {
    const { context, output } = this
    if (!context || !output) return
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.frequency.value = strong ? 1660 : 1180
    gain.gain.setValueAtTime(strong ? 0.22 : 0.12, at)
    gain.gain.exponentialRampToValueAtTime(0.0005, at + 0.045)
    oscillator.connect(gain).connect(output)
    oscillator.start(at)
    oscillator.stop(at + 0.05)
  }
  private noise?: AudioBuffer
  /** A short closed hi-hat: bright noise with a quick decay. */
  hat(at: number, accent: boolean) {
    const { context, output } = this
    if (!context || !output) return
    if (!this.noise) {
      this.noise = context.createBuffer(1, context.sampleRate * 0.2, context.sampleRate)
      const data = this.noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    }
    const source = context.createBufferSource()
    source.buffer = this.noise
    const highpass = context.createBiquadFilter()
    highpass.type = "highpass"
    highpass.frequency.value = 7500
    const gain = context.createGain()
    const level = accent ? 0.11 : 0.07
    gain.gain.setValueAtTime(level, at)
    gain.gain.exponentialRampToValueAtTime(0.0004, at + 0.05)
    source.connect(highpass).connect(gain).connect(output)
    source.start(at)
    source.stop(at + 0.12)
  }
  silence() {
    if (!this.context) return
    const now = this.context.currentTime
    for (const { source, gain } of this.voices) {
      gain.gain.cancelScheduledValues(now)
      gain.gain.setTargetAtTime(0, now, 0.025)
      source.stop(now + 0.15)
    }
    this.voices.clear()
  }
}
export const synth = new Synth()

/** Let notes ring for as long as the pedal was down. */
export function pedalled(notes: Note[], pedals: [number, number][]) {
  if (!pedals.length) return notes
  return notes.map((n) => {
    const held = pedals.find(([a, b]) => n.end >= a && n.end < b)
    return held ? { ...n, end: Math.min(held[1], n.end + 4) } : n
  })
}
