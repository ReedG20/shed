import { clusters } from "./hands.ts"
import { scoreTake } from "./score.ts"
import { noteName } from "./theory.ts"
import type {
  Message,
  ModelId,
  Notation,
  Note,
  Overlay,
  Recording,
  Section,
  Take,
} from "./types.ts"

const names: Record<ModelId, string> = {
  transkun: "Transkun V2",
  dettato: "Dettato 2.0.1",
}

/** Changes whenever Claude's picture of the notes would be out of date. */
export function fingerprint(section: Section) {
  const take = section.model && section.takes[section.model]
  let hash = 5381
  const text =
    section.model +
    JSON.stringify(notationOf(section) ?? {}) +
    (take?.notes.map((n) => n.id + n.pitch + n.hand + n.start).join() ?? "")
  for (let i = 0; i < text.length; i++)
    hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0
  return hash.toString(36)
}

function transcription(recording: Recording, section: Section, take: Take) {
  const score = scoreTake(take, section.start, section.end, {
    notation: notationOf(section),
  })
  const lines = clusters(take.notes).map((group) => {
    const at = score.positions.get(group[0].id)
    const hand = (h: "L" | "R") => {
      const notes = group.filter((n) => n.hand === h)
      return notes.length
        ? " " +
            h +
            " " +
            notes
              .map(
                (n) =>
                  `${n.id}=${noteName(n.pitch, score.key)}/${(n.end - n.start).toFixed(2)}/${n.velocity}`
              )
              .join(" ")
        : ""
    }
    return `${group[0].start.toFixed(2)}s ${at ? at.bar + "|" + at.beat : "?"}${hand("L")}${hand("R")}`
  })
  const symbols = take.chords ?? section.chords
  const chords = symbols
    ?.map(
      (c) =>
        c.start.toFixed(1) +
        "s " +
        c.symbol +
        (c.roman ? " (" + c.roman + ")" : "")
    )
    .join(", ")
  return `<transcription>
Recording: ${recording.title}${recording.artist ? (recording.url ? ", uploaded by " : " by ") + recording.artist : ""}. ${recording.band ? "A band recording: the bass and others may leak in, and the bass likely plays the roots." : "Solo piano."}
Passage: ${section.start.toFixed(2)}s to ${section.end.toFixed(2)}s of ${recording.duration.toFixed(0)}s. ${
    take.rewrite
      ? `This is version ${section.model}, “${take.rewrite.title}”, which you rewrote from the ${names[take.rewrite.from]} transcription. It is not what was played on the recording.`
      : `Transcribed by ${names[section.model as ModelId]}`
  }${take.edited ? (take.rewrite ? " The user has edited it since." : ", then corrected by the user.") : take.rewrite ? "" : "."}
Automatic guesses: ${score.key.name}, ${score.meter}/4, about ${Math.round(score.tempo)} bpm, ${score.swing ? "swung" : "straight"} eighths.${score.grid.tracked ? "" : " No steady beat was found, so ignore bar numbers."}${chords ? "\nChord symbols now on the music: " + chords : ""}
Each line is one attack: time, bar|beat, then for each hand (L, R) id=pitch/seconds held/velocity. The hand split is estimated.
${lines.join("\n")}
</transcription>`
}

export function askText(options: {
  recording: Recording
  section: Section
  question: string
  about?: string[]
  loop?: [number, number]
  music: boolean
  history: Message[]
}) {
  const { recording, section, question, about, loop, music, history } = options
  const take = section.takes[section.model!]!
  const parts: string[] = []
  if (music) parts.push(transcription(recording, section, take))
  const past = history.filter((m) => m.text).slice(-6)
  if (past.length)
    parts.push(
      "<earlier_conversation>\n" +
        past
          .map(
            (m) =>
              (m.role === "user" ? "User: " : "You: ") + m.text.slice(0, 1200)
          )
          .join("\n\n") +
        "\n</earlier_conversation>"
    )
  const picked = about?.length
    ? take.notes.filter((n) => about.includes(n.id))
    : []
  if (picked.length)
    parts.push(
      "The user selected these notes and is asking about them: " +
        picked
          .slice(0, 80)
          .map(
            (n) =>
              n.id + "=" + noteName(n.pitch) + "@" + n.start.toFixed(2) + "s"
          )
          .join(", ")
    )
  if (loop)
    parts.push(
      `The user is looping just ${loop[0].toFixed(2)}s to ${loop[1].toFixed(2)}s.`
    )
  parts.push(question)
  return parts.join("\n\n")
}

/**
 * The two models give notes different ids. Carry a mark drawn on one reading
 * over to the other by finding the same key struck at the same moment.
 */
export function carry(overlay: Overlay, notes: Note[], from?: Note[]): Overlay {
  const here = new Set(notes.map((n) => n.id))
  if (!from || overlay.notes.every((id) => here.has(id))) return overlay
  const source = new Map(from.map((n) => [n.id, n]))
  const match = (id: string) => {
    if (here.has(id)) return id
    const n = source.get(id)
    if (!n) return
    let best: Note | undefined
    for (const m of notes)
      if (
        m.pitch === n.pitch &&
        Math.abs(m.start - n.start) < 0.12 &&
        (!best || Math.abs(m.start - n.start) < Math.abs(best.start - n.start))
      )
        best = m
    return best?.id
  }
  return {
    ...overlay,
    notes: overlay.notes.flatMap((id) => match(id) ?? []),
    noteLabels: Object.fromEntries(
      Object.entries(overlay.noteLabels ?? {}).flatMap(([id, label]) => {
        const to = match(id)
        return to ? [[to, label]] : []
      })
    ),
    links: overlay.links?.flatMap((l) => {
      const [a, b] = [match(l.from), match(l.to)]
      return a && b ? [{ ...l, from: a, to: b }] : []
    }),
  }
}

/** The section's notation, with what a rewrite changed for itself. */
export const notationOf = (section: Section): Notation | undefined => {
  const own = section.model && section.takes[section.model]?.notation
  return own ? { ...section.notation, ...own } : section.notation
}
