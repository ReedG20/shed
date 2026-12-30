import { useSyncExternalStore } from "react"
import { countLoop, setPracticeSection, trackPractice } from "./activity"
import { askText, fingerprint } from "./lib/ask"
import { splitHands } from "./lib/hands"
import { clock } from "./lib/time"
import type {
  Conversation,
  Message,
  ModelId,
  Notation,
  Note,
  PracticeLog,
  Recording,
  Section,
  Step,
  Take,
  TakeId,
} from "./lib/types"
import { player } from "./player"
import { settings } from "./settings"
import type { ClaudeModel, ClaudeStatus, ShedEvent } from "./shed"

/** "new", "library", "practice", or a recording id. */
export type Page = string
export type Import = {
  id: string
  name: string
  label: string
  value: number
  error?: string
}
export type Job = {
  section: string
  model: ModelId
  stage: string
  value: number
  error?: string
}
type State = {
  loaded: boolean
  recordings: Recording[]
  stack: Page[]
  index: number
  /** The section open in each recording. */
  open: Record<string, string | undefined>
  imports: Import[]
  jobs: Record<string, Job>
  /** Section id to the question Claude is working on there. */
  asks: Record<string, string>
  engine: {
    ready: boolean
    installing: boolean
    label?: string
    value?: number
    error?: string
  }
  claude?: ClaudeStatus
  models: ClaudeModel[]
  limits?: { session?: number; week?: number }
  practice: PracticeLog
  /** A downloaded version, waiting for a restart. */
  update?: string
  error: string
}

let state: State = {
  loaded: false,
  recordings: [],
  stack: ["new"],
  index: 0,
  open: {},
  imports: [],
  jobs: {},
  asks: {},
  // Assume ready until told otherwise, so setup never flashes up.
  engine: { ready: true, installing: false },
  models: [],
  practice: { days: {} },
  error: "",
}
const listeners = new Set<() => void>()
export const get = () => state
function put(change: Partial<State>) {
  state = { ...state, ...change }
  listeners.forEach((f) => f())
}
export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => pick(state)
  )
}
export const say = (error: unknown) =>
  put({ error: error instanceof Error ? error.message : String(error ?? "") })
const without = <T>(record: Record<string, T>, key: string) =>
  Object.fromEntries(
    Object.entries(record).filter(([k]) => k !== key)
  ) as Record<string, T>
export const uid = () => crypto.randomUUID()

// ------------------------------------------------------------------ pages

export const page = (s = state) => s.stack[s.index]
export function go(to: Page) {
  if (page() === to) return
  const stack = [...state.stack.slice(0, state.index + 1), to].slice(-60)
  put({ stack, index: stack.length - 1, error: "" })
  arrive()
}
export function travel(by: number) {
  const index = state.index + by
  if (!state.stack[index]) return
  put({ index, error: "" })
  arrive()
}
function arrive() {
  const recording = find(page())
  if (!recording) {
    player.pause()
    setPracticeSection()
    return
  }
  player.open(
    "shed://library/" + recording.id + "/" + recording.audio,
    recording.duration
  )
  patch(recording.id, (r) => ({ ...r, opened: Date.now() }))
  openSection(recording.id, state.open[recording.id])
}
export function openSection(recording: string, section?: string) {
  put({ open: { ...state.open, [recording]: section } })
  if (page() !== recording) return go(recording)
  setPracticeSection(section)
  const s = find(recording)?.sections.find((x) => x.id === section)
  if (s) {
    player.setLoop([s.start, s.end])
    if (!player.playing) player.cue(s.start)
  }
}

// ------------------------------------------------------------- recordings

export const find = (id: string) => state.recordings.find((r) => r.id === id)

/** Re-read the library from disk. Returns true once it has loaded. */
export function reload() {
  return window.shed
    .list()
    .then((recordings) => {
      put({
        loaded: true,
        // An answer cut off by quitting is not still running.
        recordings: recordings.map((r) => ({
          ...r,
          sections: r.sections
            .filter((s) => Object.keys(s.takes).length)
            .map((s) => ({
              ...s,
              messages: s.messages.map((m) =>
                m.role === "assistant" && !m.text && !m.error && !m.overlays
                  ? { ...m, stopped: true }
                  : m
              ),
            })),
        })),
      })
      return true
    })
    .catch(say)
}
const unsaved = new Map<string, number>()
function flush(id: string) {
  clearTimeout(unsaved.get(id))
  unsaved.delete(id)
  const recording = find(id)
  if (recording) window.shed.save(recording).catch(say)
}
export function patch(id: string, change: (r: Recording) => Recording) {
  put({
    recordings: state.recordings.map((r) => (r.id === id ? change(r) : r)),
  })
  clearTimeout(unsaved.get(id))
  unsaved.set(
    id,
    window.setTimeout(() => flush(id), 500)
  )
}
export function patchSection(
  recording: string,
  section: string,
  change: (s: Section) => Section
) {
  patch(recording, (r) => ({
    ...r,
    sections: r.sections.map((s) => (s.id === section ? change(s) : s)),
  }))
}
export async function trash(id: string) {
  try {
    clearTimeout(unsaved.get(id))
    unsaved.delete(id)
    if (page() === id) {
      player.close()
      go("library")
    }
    await window.shed.trash(id)
    const stack = state.stack.filter((p) => p !== id)
    put({
      recordings: state.recordings.filter((r) => r.id !== id),
      stack,
      index: Math.max(0, stack.lastIndexOf(page())),
    })
  } catch (error) {
    say(error)
  }
}
export function removeSection(recording: string, section: string) {
  if (state.asks[section]) stopAsking(section)
  if (state.open[recording] === section) openSection(recording)
  patch(recording, (r) => ({
    ...r,
    sections: r.sections.filter((s) => s.id !== section),
  }))
}

const isLink = (text: string) => /^https?:\/\/\S+\.\S+$/i.test(text.trim())
export async function add(source: string, band = false) {
  const text = source.trim()
  const link = isLink(text) || /^(www\.|youtu)/.test(text)
  const id = uid()
  const name = link
    ? text.replace(/^https?:\/\/(www\.)?/, "")
    : text.split("/").pop()!
  const change = (c: Partial<Import>) =>
    put({
      imports: state.imports.map((i) => (i.id === id ? { ...i, ...c } : i)),
    })
  put({
    imports: [{ id, name, label: "Starting", value: 0 }, ...state.imports],
    error: "",
  })
  try {
    const recording = await window.shed.add(
      id,
      link
        ? { url: /^https?:/i.test(text) ? text : "https://" + text }
        : { path: text }
    )
    put({ imports: state.imports.filter((i) => i.id !== id) })
    if (!recording) return
    put({ recordings: [{ ...recording, band }, ...state.recordings] })
    // Do not pull the user away from something they moved on to.
    if (page() === "new") go(recording.id)
    else patch(recording.id, (r) => r)
  } catch (error) {
    change({ error: (error as Error).message })
  }
}
export function dismissImport(id: string) {
  void window.shed.cancel(id)
  put({ imports: state.imports.filter((i) => i.id !== id) })
}

// ---------------------------------------------------------- transcription

/** Transcribe a range, or add another model's reading to a section. */
export async function transcribe(
  recordingId: string,
  target: { section: string } | { start: number; end: number },
  model: ModelId = settings().model
): Promise<string | undefined> {
  const recording = find(recordingId)
  if (!recording) return
  if (!state.engine.ready) {
    say("Set up transcription first. It takes a few minutes, once.")
    return
  }
  const existing =
    "section" in target
      ? recording.sections.find((s) => s.id === target.section)
      : undefined
  const id = existing?.id ?? uid()
  const range = existing ?? (target as { start: number; end: number })
  const start = Math.round(range.start * 100) / 100
  const end = Math.round(range.end * 100) / 100
  if (state.jobs[id] && !state.jobs[id].error) return
  if (!existing)
    patch(recordingId, (r) => ({
      ...r,
      sections: [
        ...r.sections,
        {
          id,
          name: clock(start) + " – " + clock(end),
          start,
          end,
          created: Date.now(),
          model,
          takes: {},
          messages: [],
        },
      ].sort((a, b) => a.start - b.start),
    }))
  openSection(recordingId, id)
  const job = (change: Partial<Job>) =>
    put({ jobs: { ...state.jobs, [id]: { ...state.jobs[id], ...change } } })
  job({ section: id, model, stage: "start", value: 0, error: undefined })
  try {
    const raw = await window.shed.transcribe(id, recording, {
      start,
      end,
      model,
    })
    const letter = model === "dettato" ? "d" : "n"
    const notes: Note[] = splitHands(
      raw.notes
        .map(([s, e, pitch, velocity]) => ({
          start: s,
          end: e,
          pitch,
          velocity,
        }))
        .sort((a, b) => a.start - b.start || a.pitch - b.pitch)
    ).map((n, i) => ({ ...n, id: letter + (i + 1) }))
    const take: Take = { ...raw, notes }
    patchSection(recordingId, id, (s) => ({
      ...s,
      model,
      takes: { ...s.takes, [model]: take },
    }))
    const jobs = without(state.jobs, id)
    put({ jobs })
    return id
  } catch (error) {
    job({ error: (error as Error).message })
  }
}
export function dismissJob(recording: string, id: string) {
  const jobs = without(state.jobs, id)
  put({ jobs })
  const section = find(recording)?.sections.find((s) => s.id === id)
  if (section && !Object.keys(section.takes).length)
    removeSection(recording, id)
}
export async function setup() {
  put({
    engine: { ready: false, installing: true, label: "Starting", value: 0 },
  })
  try {
    await window.shed.setup()
    put({ engine: { ready: true, installing: false } })
  } catch (error) {
    put({
      engine: {
        ready: false,
        installing: false,
        error: (error as Error).message,
      },
    })
  }
}

// ----------------------------------------------------------------- Claude

/** Change one message, even in a conversation that has been put away. */
function editMessage(s: Section, id: string, change: (m: Message) => Message) {
  const edit = (list: Message[]) =>
    list.map((m) => (m.id === id ? change(m) : m))
  return {
    ...s,
    messages: edit(s.messages),
    chats: s.chats?.map((c) => ({ ...c, messages: edit(c.messages) })),
  }
}
const everyMessage = (s: Section) => [
  ...s.messages,
  ...(s.chats ?? []).flatMap((c) => c.messages),
]
/** Change how a take is written. A rewrite keeps its own, for itself. */
export function notate(
  s: Section,
  id: TakeId | undefined,
  change: Notation
): Section {
  const take = id && s.takes[id]
  if (!take) return s
  if (!take.rewrite) return { ...s, notation: { ...s.notation, ...change } }
  const own = { ...take, notation: { ...take.notation, ...change } }
  return { ...s, takes: { ...s.takes, [id]: own } }
}
const putAway = (s: Section): Conversation[] => [
  ...(s.messages.length
    ? [
        {
          id: s.messages[0].id,
          messages: s.messages,
          session: s.session,
          seen: s.seen,
        },
      ]
    : []),
  ...(s.chats ?? []),
]
/** Start over with clean music. The old conversation stays in the list. */
export function newChat(recording: string, section: string) {
  stopAsking(section)
  patchSection(recording, section, (s) => ({
    ...s,
    chats: putAway(s),
    messages: [],
    session: undefined,
    seen: undefined,
  }))
}
export function openChat(recording: string, section: string, id: string) {
  stopAsking(section)
  patchSection(recording, section, (s) => {
    const chat = s.chats?.find((c) => c.id === id)
    if (!chat) return s
    return {
      ...s,
      chats: putAway(s).filter((c) => c.id !== id),
      messages: chat.messages,
      session: chat.session,
      seen: chat.seen,
    }
  })
}
export function deleteChat(recording: string, section: string) {
  stopAsking(section)
  patchSection(recording, section, (s) => ({
    ...s,
    messages: [],
    session: undefined,
    seen: undefined,
  }))
}

/** Take a reply's marks off the music. The chat keeps them. */
export function clearMarks(recording: string, section: string) {
  patchSection(recording, section, (s) => ({
    ...s,
    messages: s.messages.map((m) =>
      m.overlays?.length ? { ...m, cleared: true } : m
    ),
  }))
}
export function restoreMarks(
  recording: string,
  section: string,
  message: string
) {
  if (
    find(recording)
      ?.sections.find((s) => s.id === section)
      ?.messages.some((m) => m.id === message && m.cleared)
  )
    patchSection(recording, section, (s) =>
      editMessage(s, message, (m) => ({ ...m, cleared: undefined }))
    )
}

const nextMark = (s: Section) =>
  Math.max(
    0,
    ...s.messages
      .flatMap((m) => m.overlays ?? [])
      .map((o) => Number(o.id.slice(1)) || 0)
  )

export async function ask(
  recordingId: string,
  sectionId: string,
  text: string,
  options: { about?: string[]; prompt?: string } = {}
) {
  const recording = find(recordingId)
  const section = recording?.sections.find((s) => s.id === sectionId)
  const model = section?.model
  const take = model && section.takes[model]
  if (!recording || !section || !take || state.asks[sectionId]) return
  const id = uid()
  const { about, prompt } = options
  const question: Message = {
    id: uid(),
    role: "user",
    text,
    time: Date.now(),
    about,
    model,
  }
  const reply: Message = {
    id,
    role: "assistant",
    text: "",
    time: Date.now(),
    model,
    steps: [],
  }
  put({ asks: { ...state.asks, [sectionId]: id } })
  const { loop } = player
  const inner =
    loop && (loop[0] > section.start + 0.3 || loop[1] < section.end - 0.3)
      ? loop
      : undefined
  const before = fingerprint(section)
  const send = (session?: string) =>
    window.shed.ask({
      id,
      prompt: askText({
        recording,
        section,
        question: prompt ?? text,
        about,
        loop: inner,
        // Only send the notes again when Claude has not seen this version.
        music: !session || section.seen !== before,
        history: session ? [] : section.messages,
      }),
      notes: take.notes,
      nextVersion: section.next?.version ?? 1,
      nextNote: section.next?.note ?? 1,
      start: section.start,
      end: section.end,
      marks: nextMark(section),
      session,
      model: settings().claude,
      effort: settings().effort || undefined,
    })
  patchSection(recordingId, sectionId, (s) => ({
    ...s,
    messages: [...s.messages, question, reply],
  }))
  const finish = (change: Partial<Message>, session?: string) => {
    patchSection(recordingId, sectionId, (s) => {
      const next = editMessage(s, id, (m) => ({
        ...m,
        ...change,
        steps: m.steps?.map((x) => ({ ...x, done: true })),
      }))
      if (!session) return next
      // Claude just changed what is on screen, so send the notes next time.
      const wrote = everyMessage(s).some((m) => m.id === id && m.versions)
      const seen = wrote ? undefined : before
      const mine = (messages: Message[]) => messages.some((m) => m.id === id)
      if (mine(next.messages)) return { ...next, session, seen }
      return {
        ...next,
        chats: next.chats?.map((c) =>
          mine(c.messages) ? { ...c, session, seen } : c
        ),
      }
    })
    const asks = without(state.asks, sectionId)
    put({ asks })
  }
  try {
    let result = await send(section.session)
    if (result.lost) result = await send()
    finish({ error: result.error, stopped: result.stopped }, result.session)
  } catch (error) {
    finish({ error: (error as Error).message })
  }
}
export function stopAsking(section: string) {
  const id = state.asks[section]
  if (id) void window.shed.stop(id)
}

type ClaudeEvent = { kind: string; job: string } & Record<string, unknown>
function hear(event: ClaudeEvent) {
  if (event.kind === "limits")
    return put({ limits: event.limits as State["limits"] })
  // The last events can land just after the answer resolves, so look for the
  // message itself and not for a running question.
  const has = (s: Section) => everyMessage(s).some((m) => m.id === event.job)
  const recording = state.recordings.find((r) => r.sections.some(has))
  const sectionId = recording?.sections.find(has)?.id
  if (!sectionId || !recording) return
  const message = (change: (m: Message) => Message) =>
    patchSection(recording.id, sectionId, (s) =>
      editMessage(s, event.job, change)
    )
  const e = event as never as {
    text: string
    overlay: NonNullable<Message["overlays"]>[number]
    exercise: NonNullable<Message["exercises"]>[number]
    questions: string[]
    chords: Section["chords"]
    notation: Section["notation"]
    id: string
    label: string
    failed: boolean
    version: { id: TakeId; title: string; detail?: string; notes: Note[] }
  }
  switch (event.kind) {
    case "text":
      return message((m) => ({ ...m, text: e.text }))
    case "overlay":
      return message((m) => ({
        ...m,
        overlays: [...(m.overlays ?? []), e.overlay],
      }))
    case "exercise":
      return message((m) => ({
        ...m,
        exercises: [...(m.exercises ?? []), e.exercise],
      }))
    case "questions":
      return message((m) => ({ ...m, questions: e.questions }))
    case "step":
      return message((m) => ({
        ...m,
        steps: [
          ...(m.steps ?? []),
          { id: e.id, label: e.label } satisfies Step,
        ],
      }))
    case "stepDone":
      return message((m) => ({
        ...m,
        steps: m.steps?.map((x) =>
          x.id === e.id ? { ...x, done: true, failed: e.failed } : x
        ),
      }))
    case "chords":
      return patchSection(recording.id, sectionId, (s) => {
        // Changes for a rewrite must not replace those of the recording.
        const id = everyMessage(s).find((m) => m.id === event.job)?.model
        const take = id && s.takes[id]
        if (!take) return s
        return {
          ...s,
          chordsHidden: undefined,
          ...(take.rewrite
            ? { takes: { ...s.takes, [id!]: { ...take, chords: e.chords } } }
            : { chords: e.chords }),
        }
      })
    case "version":
      return patchSection(recording.id, sectionId, (s) => {
        const { id, title, detail, notes } = e.version
        const asked = everyMessage(s).find((m) => m.id === event.job)
        const base = asked?.model && s.takes[asked.model]
        if (!base) return s
        const from = base.rewrite?.from ?? (asked.model as ModelId)
        const take: Take = {
          ...base,
          notes,
          edited: undefined,
          rewrite: { title, detail, from },
        }
        return editMessage(
          {
            ...s,
            model: id,
            takes: { ...s.takes, [id]: take },
            next: {
              version: Math.max(s.next?.version ?? 1, Number(id.slice(1)) + 1),
              note: Math.max(
                s.next?.note ?? 1,
                ...notes
                  .filter((n) => n.id[0] === "r")
                  .map((n) => Number(n.id.slice(1)) + 1)
              ),
            },
          },
          event.job,
          (m) => ({
            ...m,
            model: id,
            versions: [...(m.versions ?? []).filter((v) => v !== id), id],
          })
        )
      })
    case "notation":
      return patchSection(recording.id, sectionId, (s) => {
        const id = everyMessage(s).find((m) => m.id === event.job)?.model
        return notate(s, id, e.notation!)
      })
  }
}

export async function connectClaude() {
  const claude = await window.shed.claudeStatus()
  put({ claude })
  if (claude.signedIn && !state.models.length)
    put({ models: await window.shed.models().catch(() => []) })
}

// ---------------------------------------------------------------- startup

/** While developing, a reload comes back to the passage being practised. */
function resume() {
  try {
    const place = JSON.parse(localStorage.getItem("place") ?? "")
    put({ open: place.open })
    if (find(place.page)) go(place.page)
  } catch {
    // Nothing saved yet.
  }
}

/** The settings window shares the store but never plays, saves or tracks. */
export function start(main = true) {
  const off = window.shed.on((event: ShedEvent) => {
    if (event.type === "import")
      put({
        imports: state.imports.map((i) =>
          i.id === event.job
            ? { ...i, label: String(event.label), value: Number(event.value) }
            : i
        ),
      })
    if (event.type === "transcribe") {
      const id = String(event.job)
      if (state.jobs[id])
        put({
          jobs: {
            ...state.jobs,
            [id]: {
              ...state.jobs[id],
              stage: String(event.stage),
              value: Number(event.value),
            },
          },
        })
    }
    if (event.type === "setup")
      put({
        engine:
          event.value === 1
            ? { ready: true, installing: false }
            : {
                ready: false,
                installing: true,
                label: String(event.label),
                value: Number(event.value),
              },
      })
    if (event.type === "update") put({ update: String(event.version) })
    if (event.type === "claude") hear(event as unknown as ClaudeEvent)
  })
  window.shed
    .engine()
    .then((engine) => put({ engine }))
    .catch(say)
  void connectClaude().catch(() => {})
  if (!main) return off
  window.shed
    .update()
    .then((update) => update && put({ update }))
    .catch(() => {})
  void reload().then((ok) => {
    if (ok && import.meta.env.DEV) resume()
  })
  window.shed
    .practice()
    .then((practice) => put({ practice }))
    .catch(say)
  const stopTracking = trackPractice((practice) => put({ practice }))
  player.onLoop = (rate) => {
    countLoop()
    const id = page()
    const open = state.open[id]
    if (!open) return
    const section = find(id)?.sections.find((s) => s.id === open)
    if (section && rate > (section.bestRate ?? 0))
      patchSection(id, open, (s) => ({ ...s, bestRate: rate }))
  }
  const leave = () => {
    ;[...unsaved.keys()].forEach(flush)
    const { open } = state
    if (import.meta.env.DEV)
      localStorage.setItem("place", JSON.stringify({ page: page(), open }))
  }
  window.addEventListener("pagehide", leave)
  return () => {
    off()
    stopTracking()
    window.removeEventListener("pagehide", leave)
  }
}
