export type Hand = "L" | "R"
export type ModelId = "transkun" | "dettato"
export type Tint = "blue" | "amber" | "green" | "pink" | "violet"

export type Note = {
  id: string
  /** Seconds in the recording. */
  start: number
  end: number
  pitch: number
  velocity: number
  hand: Hand
}

/** One model's reading of a section. */
export type Take = {
  notes: Note[]
  pedals: [number, number][]
  beats: number[]
  downbeats: number[]
  seconds: number
  edited?: boolean
}

export type Overlay = {
  id: string
  label: string
  detail?: string
  tint: Tint
  notes: string[]
  /** Set for a stretch of time rather than specific notes. */
  range?: [number, number]
  noteLabels?: Record<string, string>
  links?: { from: string; to: string; label?: string }[]
}

export type Chord = {
  id: string
  start: number
  end: number
  symbol: string
  roman?: string
  scale?: string
}

export type ExerciseNote = {
  pitch: number
  /** Quarter-note beats from the start of the exercise. */
  beat: number
  beats: number
  hand: Hand
}
export type Exercise = {
  id: string
  title: string
  why?: string
  steps: string[]
  key: string
  tempo: number
  meter: number
  notes: ExerciseNote[]
  chords?: { beat: number; symbol: string }[]
}

export type Step = {
  id: string
  label: string
  done?: boolean
  failed?: boolean
}

export type Message = {
  id: string
  role: "user" | "assistant"
  text: string
  time: number
  /** The transcription this message's marks were drawn on. */
  model?: ModelId
  /** Notes the question was about. */
  about?: string[]
  overlays?: Overlay[]
  exercises?: Exercise[]
  questions?: string[]
  steps?: Step[]
  error?: string
  stopped?: boolean
}

export type Notation = {
  key?: string
  meter?: number
  /** Moves the barline by whole beats when the tracker starts on the wrong one. */
  shift?: number
  /** 2 doubles the number of beats, 0.5 halves it. */
  pulse?: number
  swing?: boolean
}

/** An earlier conversation about a section, put away by starting a new one. */
export type Conversation = {
  id: string
  messages: Message[]
  session?: string
  seen?: string
}

export type Section = {
  id: string
  name: string
  start: number
  end: number
  created: number
  model?: ModelId
  takes: Partial<Record<ModelId, Take>>
  chords?: Chord[]
  notation?: Notation
  messages: Message[]
  /** Newest first. The open conversation is `messages`. */
  chats?: Conversation[]
  session?: string
  /** Fingerprint of the transcription Claude last saw. */
  seen?: string
  bestRate?: number
}

export type Recording = {
  id: string
  title: string
  artist?: string
  url?: string
  audio: string
  cover?: string
  duration: number
  created: number
  opened: number
  /** Other instruments are playing too. */
  band?: boolean
  sections: Section[]
}

export type PracticeDay = {
  /** Seconds using the app without going idle. */
  active: number
  /** Seconds looping, playing along or trying something at the piano. */
  practice: number
  loops: number
  sections: Record<string, { seconds: number; loops: number }>
}
export type PracticeLog = { days: Record<string, PracticeDay> }
