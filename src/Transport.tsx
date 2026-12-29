import { useRef } from "react"
import {
  ArrowDown01Icon,
  ArrowUp01Icon,
  Cursor01Icon,
  CursorRectangleSelection01Icon,
  GuitarIcon,
  MetronomeIcon,
  MinusSignIcon,
  PauseIcon,
  PlayIcon,
  PlusSignIcon,
  PreviousIcon,
  RepeatIcon,
  VolumeHighIcon,
} from "@hugeicons/core-free-icons"
import type { IconSvgElement } from "@hugeicons/react"
import { useFrame } from "./canvas"
import { Icon } from "./Icon"
import { clock } from "./lib/time"
import { player, usePlayer, type Sound } from "./player"

function Clock({ duration }: { duration: number }) {
  const text = useRef<HTMLSpanElement>(null)
  useFrame(() => {
    if (text.current) text.current.textContent = clock(player.time, true)
  }, text)
  return (
    <span className="clock">
      <span ref={text}>0:00.0</span>
      <small>{clock(duration)}</small>
    </span>
  )
}

const sounds: Record<Sound, string> = {
  recording: "Recording",
  both: "Both",
  piano: "Piano",
}

/** What dragging on the waveform does. */
export type Tool = "scrub" | "select"
const tools = [
  ["scrub", "Scrub", Cursor01Icon, "Drag to move the playhead (R)"],
  [
    "select",
    "Select",
    CursorRectangleSelection01Icon,
    "Drag to choose a passage (R). Or hold ⇧ while scrubbing.",
  ],
] as const

export function Transport({
  tool,
  onTool,
  duration,
  transcribed,
  beats,
  chords,
  transpose,
  onTranspose,
}: {
  tool: Tool
  onTool: (t: Tool) => void
  duration: number
  transcribed: boolean
  beats: boolean
  chords: boolean
  transpose: number
  onTranspose: (n: number) => void
}) {
  const p = usePlayer()
  const toggle = (
    key: "looping" | "metronome" | "bass",
    label: string,
    icon: IconSvgElement,
    title: string,
    disabled = false
  ) => (
    <button
      className="toggle"
      aria-pressed={p[key]}
      disabled={disabled}
      title={title}
      onClick={() => p.toggle(key)}
    >
      <Icon icon={icon} size={16} />
      <span>{label}</span>
    </button>
  )
  return (
    <div className="transport">
      <button
        className="icon-button"
        aria-label="Back to the start marker"
        title="Back to the start marker. ↩ plays from it again."
        onClick={() => p.back()}
      >
        <Icon icon={PreviousIcon} size={17} />
      </button>
      <button
        className="play"
        aria-label={p.playing ? "Pause" : "Play"}
        title={(p.playing ? "Pause" : "Play") + " (space)"}
        onClick={() => p.flip()}
      >
        <Icon icon={p.playing ? PauseIcon : PlayIcon} size={18} />
      </button>
      <Clock duration={duration} />
      <span className="stepper" title="Speed. Pitch stays put. (− and =)">
        <button
          aria-label="Slower"
          disabled={p.rate <= 0.25}
          onClick={() => p.setRate(p.rate - 0.05)}
        >
          <Icon icon={MinusSignIcon} size={13} strokeWidth={2.2} />
        </button>
        <button
          className="value"
          aria-label={"Speed " + Math.round(p.rate * 100) + "%"}
          onClick={async () => {
            const id = await window.shed.menu(
              [25, 40, 50, 60, 70, 80, 90, 100, 110, 125].map((n) => ({
                label: n + "%",
                id: String(n),
                checked: Math.round(p.rate * 100) === n,
              }))
            )
            if (id) p.setRate(Number(id) / 100)
          }}
        >
          {Math.round(p.rate * 100)}%
        </button>
        <button
          aria-label="Faster"
          disabled={p.rate >= 1.5}
          onClick={() => p.setRate(p.rate + 0.05)}
        >
          <Icon icon={PlusSignIcon} size={13} strokeWidth={2.2} />
        </button>
      </span>
      <span
        className="segments tools-choice"
        role="radiogroup"
        aria-label="Waveform tool"
      >
        {tools.map(([id, label, icon, title]) => (
          <button
            key={id}
            role="radio"
            aria-checked={tool === id}
            aria-label={label}
            title={title}
            onClick={() => onTool(id)}
          >
            <Icon icon={icon} size={15} />
            <span>{label}</span>
          </button>
        ))}
      </span>
      <span className="toggles">
        {toggle(
          "looping",
          "Loop",
          RepeatIcon,
          "Repeat the chosen passage (L)",
          !p.loop
        )}
        {toggle(
          "metronome",
          "Click",
          MetronomeIcon,
          beats
            ? "Click along with the recording’s own beat (M)"
            : "Transcribe a passage to find its beat",
          !beats
        )}
        {toggle(
          "bass",
          "Bass",
          GuitarIcon,
          chords
            ? "Practise over a walking bass on the chords, muting the rest (B)"
            : "Ask Claude for the chords, then practise over a walking bass",
          !chords
        )}
      </span>
      <span className="spacer" />
      {transcribed && (
        <>
          <button
            className="toggle sound"
            title="What you hear (S)"
            onClick={async () => {
              const id = await window.shed.menu(
                (Object.keys(sounds) as Sound[]).map((s) => ({
                  label: s === "both" ? "Recording and Piano" : sounds[s],
                  id: s,
                  checked: p.sound === s,
                  enabled: !transpose || s === "piano",
                }))
              )
              if (id) p.setSound(id as Sound)
            }}
          >
            <Icon icon={VolumeHighIcon} size={16} />
            <b>{sounds[p.sound]}</b>
            <Icon icon={ArrowDown01Icon} size={12} strokeWidth={2} />
          </button>
          <span
            className="stepper"
            title="Transpose. Plays on the sampled piano."
          >
            <button
              aria-label="Transpose down"
              disabled={transpose <= -11}
              onClick={() => onTranspose(transpose - 1)}
            >
              <Icon icon={ArrowDown01Icon} size={14} strokeWidth={2} />
            </button>
            <button
              className="value"
              aria-label="Reset transposition"
              onClick={() => onTranspose(0)}
            >
              {transpose
                ? (transpose > 0 ? "+" : "−") + Math.abs(transpose)
                : "Key"}
            </button>
            <button
              aria-label="Transpose up"
              disabled={transpose >= 11}
              onClick={() => onTranspose(transpose + 1)}
            >
              <Icon icon={ArrowUp01Icon} size={14} strokeWidth={2} />
            </button>
          </span>
        </>
      )}
    </div>
  )
}
