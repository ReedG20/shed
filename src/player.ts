import { useSyncExternalStore } from "react"
import type { BassNote, HatBeat } from "./lib/bass"
import type { Note } from "./lib/types"
import { settings } from "./settings"
import { synth } from "./synth"

export type Sound = "recording" | "both" | "piano"
type Range = [number, number]

/**
 * One player for the whole app. The recording's own clock is the truth, and
 * the sampled piano, metronome and views all follow it.
 */
class Player {
  readonly audio = new Audio()
  playing = false
  duration = 0
  rate = 1
  loop: Range | null = null
  looping = true
  /** The start marker. Clicking sets it, and Return plays from it again. */
  start = 0
  metronome = false
  /** A practice mode: a generated walking bass alone, so you play the rest. */
  bass = false
  sound: Sound = "recording"
  loops = 0
  /** Last time a passage was being drilled, for the practice tracker. */
  drilled = 0

  onLoop?: (rate: number) => void
  private notes: Note[] = []
  private bassLine: BassNote[] = []
  private hats: HatBeat[] = []
  private beats: { time: number; strong: boolean }[] = []
  private transpose = 0
  /** Where the last tick was, to notice the playhead crossing the loop end. */
  private last = 0
  private scheduled = 0
  private timer = 0
  private source = ""
  private listeners = new Set<() => void>()
  private version = 0

  constructor() {
    this.audio.preload = "auto"
    this.audio.preservesPitch = true
    this.audio.addEventListener("ended", () => {
      if (this.loop && this.looping && this.loop[1] > this.duration - 0.2)
        this.wrap()
      else this.pause()
    })
    this.audio.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(this.audio.duration))
        this.duration = this.audio.duration
      this.audio.playbackRate = this.rate
      this.changed()
    })
  }
  subscribe = (f: () => void) => {
    this.listeners.add(f)
    return () => this.listeners.delete(f)
  }
  snapshot = () => this.version
  private changed() {
    this.version++
    this.listeners.forEach((f) => f())
  }

  open(url: string, duration: number) {
    if (this.source === url) return
    this.pause()
    this.source = url
    this.duration = duration
    this.audio.src = url
    this.loop = null
    this.start = 0
    this.rate = 1
    this.loops = 0
    this.notes = []
    this.bassLine = []
    this.hats = []
    this.bass = false
    this.beats = []
    if (this.sound !== "recording") this.sound = "recording"
    this.levels()
    this.changed()
  }
  close() {
    this.pause()
    this.source = ""
    this.audio.removeAttribute("src")
  }
  get time() {
    return this.audio.currentTime
  }
  setNotes(
    notes: Note[],
    beats: { time: number; strong: boolean }[],
    transpose: number
  ) {
    this.notes = notes
    this.beats = beats
    this.transpose = transpose
    if (transpose && this.sound !== "piano") this.setSound("piano")
    synth.silence()
    this.scheduled = this.time
  }
  /** The walking bass and its hi-hat for bass mode. Empty turns it off. */
  setBass(line: BassNote[], hats: HatBeat[] = []) {
    this.bassLine = line
    this.hats = hats
    if (!line.length && this.bass) this.bass = false
    this.levels()
    synth.silence()
    this.scheduled = this.time
    this.changed()
  }
  setSound(sound: Sound) {
    this.sound = sound
    this.levels()
    if (sound !== "recording") void synth.load().then(() => this.levels())
    synth.silence()
    this.scheduled = this.time
    this.changed()
  }
  private levels() {
    // Bass mode mutes the recording entirely — you supply the rest yourself.
    this.audio.volume = this.bass
      ? 0
      : this.sound === "piano"
        ? 0
        : this.sound === "both"
          ? 0.55
          : 1
    synth.volume = !this.bass && this.sound === "both" ? 0.7 : 1
  }
  setRate(rate: number) {
    this.rate = Math.round(Math.max(0.25, Math.min(1.5, rate)) * 100) / 100
    this.audio.playbackRate = this.rate
    synth.silence()
    this.scheduled = this.time
    this.changed()
  }
  setLoop(range: Range | null) {
    const old = this.loop
    if (range?.[0] === old?.[0] && range?.[1] === old?.[1]) return
    this.loop = range
    this.loops = 0
    if (range) {
      const outside = (t: number) => t < range[0] || t > range[1]
      if (this.start === old?.[0] || outside(this.start)) this.start = range[0]
      if (outside(this.time)) this.seek(range[0])
    }
    this.changed()
  }
  /** Playing inside the chosen passage, and not somewhere else in the tune. */
  get inside() {
    return !!this.loop && this.time >= this.loop[0] && this.time <= this.loop[1]
  }
  toggle(key: "looping" | "metronome" | "bass") {
    if (key === "bass" && !this.bass && !this.bassLine.length) return
    this[key] = !this[key]
    if ((key === "metronome" && this.metronome) || (key === "bass" && this.bass))
      void synth.load()
    if (key === "bass") {
      this.levels()
      synth.silence()
      this.scheduled = this.time
    }
    if (key === "looping" && this.looping && this.playing && !this.inside)
      if (this.loop) this.seek(this.loop[0])
    this.changed()
  }
  seek(time: number) {
    this.audio.currentTime = Math.max(0, Math.min(this.duration - 0.02, time))
    synth.silence()
    this.scheduled = this.last = this.audio.currentTime
    this.changed()
  }
  /** Move there, and make it the place to replay from. */
  cue(time: number) {
    this.start = Math.max(0, Math.min(this.duration - 0.02, time))
    this.seek(this.start)
  }
  /** Play from the very start of a note, and not a hair after it. */
  cueNote(note: Note) {
    this.cue(note.start - 0.015)
  }
  /** Hear it again from the start marker, whether playing or not. */
  replay() {
    this.drilled = Date.now()
    this.seek(this.start)
    void this.play()
  }
  /** Back to the start marker, then to the passage, then to the beginning. */
  back() {
    const stops = [this.start, this.loop?.[0] ?? 0, 0]
    this.seek(stops.find((t) => t < this.time - 0.05) ?? 0)
  }
  async play() {
    if (!this.source || this.playing) return
    const { loop } = this
    // Resting on the end of the loop, there is nothing left to play.
    if (loop && this.looping && Math.abs(this.time - loop[1]) < 0.05)
      this.seek(loop[0])
    if (this.time >= this.duration - 0.1) this.seek(loop?.[0] ?? 0)
    if (this.sound !== "recording" || this.metronome || this.bass)
      await synth.load()
    synth.resume()
    this.playing = true
    this.scheduled = this.last = this.audio.currentTime
    this.changed()
    try {
      await this.audio.play()
    } catch {
      this.playing = false
      return this.changed()
    }
    clearInterval(this.timer)
    this.timer = window.setInterval(() => this.tick(), 8)
  }
  pause() {
    if (!this.playing) return
    this.playing = false
    clearInterval(this.timer)
    this.audio.pause()
    synth.silence()
    this.changed()
  }
  /** Space. `other` does the opposite of what Settings says about stopping. */
  flip(other = false) {
    if (!this.playing) return void this.play()
    this.pause()
    if (settings().rewind !== other) this.seek(this.start)
  }
  private tick() {
    if (!this.playing) return
    const { loop } = this
    if (this.inside && (this.looping || this.rate < 1))
      this.drilled = Date.now()
    const now = this.audio.currentTime
    // Only crossing the end loops, so you can still play from beyond it.
    const looped = loop && this.looping && this.last < loop[1]
    if (looped && now >= loop[1]) return this.wrap()
    this.last = now
    const until = Math.min(now + 0.12 * this.rate, looped ? loop[1] : Infinity)
    if (this.sound !== "recording" || this.metronome || this.bass) {
      const at = (t: number) => synth.now + (t - now) / this.rate
      // Bass mode plays only the walking bass — the transcribed notes are yours.
      if (this.sound !== "recording" && !this.bass)
        for (const n of this.notes)
          if (n.start >= this.scheduled && n.start < until)
            synth.play(
              n.pitch + this.transpose,
              n.velocity,
              at(n.start),
              (n.end - n.start) / this.rate
            )
      if (this.bass) {
        for (const n of this.bassLine)
          if (n.time >= this.scheduled && n.time < until)
            synth.play(
              n.pitch,
              n.velocity,
              Math.max(synth.now, at(n.time)),
              n.length / this.rate
            )
        for (const h of this.hats)
          if (h.time >= this.scheduled && h.time < until)
            synth.hat(Math.max(synth.now, at(h.time)), h.accent)
      }
      if (this.metronome)
        for (const b of this.beats)
          if (b.time >= this.scheduled && b.time < until)
            synth.click(Math.max(synth.now, at(b.time)), b.strong)
      this.scheduled = Math.max(this.scheduled, until)
    }
  }
  private wrap() {
    if (!this.loop) return
    this.loops++
    this.onLoop?.(this.rate)
    this.audio.currentTime = this.loop[0]
    this.scheduled = this.last = this.loop[0]
    if (this.audio.paused) void this.audio.play()
    this.changed()
  }
}
export const player = new Player()
export function usePlayer() {
  useSyncExternalStore(player.subscribe, player.snapshot)
  return player
}
