import { useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  PlayIcon,
  StopIcon,
  Download04Icon,
} from "@hugeicons/core-free-icons"
import { Icon } from "./Icon"
import { writeMidi } from "./lib/midi"
import { scoreExercise } from "./lib/score"
import { parseKey, transposeKey } from "./lib/theory"
import type { Exercise } from "./lib/types"
import { player } from "./player"
import { say } from "./store"
import { synth } from "./synth"
import { engraveSvg } from "./verovio"

/** Something to play: notated, audible, and movable through every key. */
export function ExerciseCard({ exercise }: { exercise: Exercise }) {
  const [step, setStep] = useState(0)
  const [tempo, setTempo] = useState(exercise.tempo)
  const [playing, setPlaying] = useState(false)
  const [svg, setSvg] = useState("")
  const page = useRef<HTMLDivElement>(null)
  // Walk the circle of fourths, and stay within a fifth of where it started.
  const shift = (((step * 5) % 12) + 12) % 12
  const transpose = shift > 6 ? shift - 12 : shift
  const { score, key } = useMemo(() => {
    const home = parseKey(exercise.key) ?? parseKey("C")!
    const key = transpose ? transposeKey(home, transpose) : home
    return { key, score: scoreExercise(exercise, transpose, key) }
  }, [exercise, transpose])

  useEffect(() => {
    let stale = false
    engraveSvg(score.xml, { width: 330, scale: 31, compact: true })
      .then((pages) => !stale && setSvg(pages.join("")))
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [score.xml])

  useEffect(() => {
    if (!playing) return
    let frame = 0
    const beat = 60 / tempo
    const start = synth.now + 0.12
    for (const n of exercise.notes)
      synth.play(
        n.pitch + transpose,
        76,
        start + n.beat * beat,
        n.beats * beat * 0.96
      )
    const last = Math.max(...exercise.notes.map((n) => n.beat + n.beats))
    const heads = exercise.notes.map((_, i) =>
      page.current?.querySelector<SVGGElement>(`[id="x${i}"]`)
    )
    const follow = () => {
      const at = (synth.now - start) / beat
      exercise.notes.forEach((n, i) =>
        heads[i]?.classList.toggle(
          "sounding",
          at >= n.beat && at < n.beat + n.beats
        )
      )
      if (at > last + 0.2) setPlaying(false)
      else frame = requestAnimationFrame(follow)
    }
    follow()
    return () => {
      cancelAnimationFrame(frame)
      synth.silence()
      heads.forEach((h) => h?.classList.remove("sounding"))
    }
  }, [playing, exercise, transpose, tempo])

  const move = (by: number) => {
    setPlaying(false)
    setStep((s) => s + by)
  }
  return (
    <section className="exercise" aria-label={"Exercise: " + exercise.title}>
      <header>
        <strong>{exercise.title}</strong>
        {exercise.why && <small>{exercise.why}</small>}
      </header>
      <div
        ref={page}
        className="exercise-sheet engraving"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <div className="exercise-tools">
        <button
          className="round"
          aria-label={playing ? "Stop" : "Play exercise"}
          onClick={async () => {
            if (playing) return setPlaying(false)
            player.pause()
            await synth.load()
            synth.resume()
            setPlaying(true)
          }}
        >
          <Icon icon={playing ? StopIcon : PlayIcon} size={15} />
        </button>
        <span className="stepper">
          <button
            aria-label="Previous key"
            title="Previous key"
            onClick={() => move(-1)}
          >
            <Icon icon={ArrowLeft01Icon} size={14} strokeWidth={2} />
          </button>
          <b>{key.name.replace(/(?<=^[A-G])b/, "♭").replace("#", "♯")}</b>
          <button
            aria-label="Next key"
            title="Next key, around the circle of fourths"
            onClick={() => move(1)}
          >
            <Icon icon={ArrowRight01Icon} size={14} strokeWidth={2} />
          </button>
        </span>
        <label className="tempo">
          <input
            type="number"
            aria-label="Tempo"
            min={30}
            max={300}
            value={tempo}
            onChange={(e) => {
              setPlaying(false)
              setTempo(
                Math.max(20, Math.min(320, Number(e.target.value) || 20))
              )
            }}
          />
          bpm
        </label>
        <button
          className="icon-button"
          aria-label="Save exercise as MIDI"
          title="Save as MIDI"
          onClick={() => {
            const beat = 60 / tempo
            const notes = exercise.notes.map((n, i) => ({
              id: "x" + i,
              start: n.beat * beat,
              end: (n.beat + n.beats) * beat,
              pitch: n.pitch,
              velocity: 76,
              hand: n.hand,
            }))
            window.shed
              .export(
                exercise.title + ".mid",
                writeMidi({ notes, pedals: [] }, 0, {
                  tempo,
                  transpose,
                  name: exercise.title,
                })
              )
              .catch(say)
          }}
        >
          <Icon icon={Download04Icon} size={15} />
        </button>
      </div>
      {exercise.steps.length > 0 && (
        <ol>
          {exercise.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      )}
    </section>
  )
}
