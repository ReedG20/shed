import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import {
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  KeyboardIcon,
  MusicNote03Icon,
  RepeatIcon,
  Share03Icon,
  SlidersHorizontalIcon,
  Tag01Icon,
  Undo02Icon,
  ViewIcon,
  ViewOffIcon,
} from "@hugeicons/core-free-icons"
import { Chat, type Pointing } from "./Chat"
import { Divider } from "./Divider"
import { Icon } from "./Icon"
import { Keyboard } from "./Keyboard"
import { carry, notationOf } from "./lib/ask"
import { swingHats, walkingBass } from "./lib/bass"
import { span } from "./lib/keys"
import { writeMidi } from "./lib/midi"
import { pretty, scoreTake } from "./lib/score"
import {
  detectKey,
  MAJOR_KEYS,
  MINOR_KEYS,
  nameChord,
  noteName,
  parseKey,
  transposeKey,
  transposeSymbol,
} from "./lib/theory"
import { clock } from "./lib/time"
import type {
  Message,
  ModelId,
  Note,
  Notation,
  Overlay,
  Recording,
  Section,
  TakeId,
} from "./lib/types"
import { MODELS, takeName } from "./models"
import { useHeldKeys, usePianoName } from "./piano"
import { player, usePlayer } from "./player"
import { Roll, type Labels } from "./Roll"
import { set, useSettings } from "./settings"
import { Setup } from "./Setup"
import { Sheet } from "./Sheet"
import {
  ask,
  clearMarks,
  deleteChat,
  dismissJob,
  newChat,
  notate,
  openChat,
  openSection,
  patchSection,
  restoreMarks,
  say,
  stopAsking,
  transcribe,
  useStore,
} from "./store"
import { pedalled } from "./synth"
import { Transport, type Tool } from "./Transport"
import { engraveSvg } from "./verovio"
import { Waveform } from "./Waveform"

const LONGEST = 180
const stages: Record<string, string> = {
  start: "Getting ready",
  load: "Loading the model",
  loading: "Loading the model",
  transcribe: "Listening for notes",
  notes: "Listening for notes",
  beats: "Finding the beat",
}
const flat = (s: string) =>
  s.replace(/(?<=[A-G])b/g, "♭").replace(/(?<=[A-G])#/g, "♯")
const none: ReadonlySet<string> = new Set()

/** The notes a reply's marks were drawn on. */
const drawnOn = (message?: Message, section?: Section) =>
  message?.model && section?.takes[message.model]?.notes
const firstNote = (overlay: Overlay, notes: Note[], from?: Note[]) => {
  const here = new Set(carry(overlay, notes, from).notes)
  return notes
    .filter((n) => here.has(n.id))
    .reduce<Note | undefined>(
      (a, n) => (a && a.start <= n.start ? a : n),
      undefined
    )
}

export function Study({ recording }: { recording: Recording }) {
  const { view, chat, chatWidth, waveHeight, model } = useSettings()
  const p = usePlayer()
  const openId = useStore((s) => s.open[recording.id])
  const jobs = useStore((s) => s.jobs)
  const asks = useStore((s) => s.asks)
  const engine = useStore((s) => s.engine)
  const [size, setSize] = useState({
    width: window.innerWidth,
    height: window.innerHeight,
  })
  const [labels, setLabels] = useState<Labels>("names")
  const [strip, setStrip] = useState(true)
  const [tool, setTool] = useState<Tool>("scrub")
  // Marks show with the chat and leave with it, until you say otherwise.
  const [marksFor, setMarksFor] = useState({ chat, on: chat })
  const marks = marksFor.chat === chat ? marksFor.on : chat
  const showMarks = useCallback(
    (on: boolean) => setMarksFor({ chat, on }),
    [chat]
  )
  const [transpositions, setTranspositions] = useState<Record<string, number>>(
    {}
  )
  const [picked, setPicked] = useState<{ section?: string; ids: string[] }>({
    ids: [],
  })
  const [shownFor, setShown] = useState<{
    section?: string
    message?: string
    focus?: string
  }>({})
  const [pointing, setPointing] = useState<Pointing>()
  const undo = useRef<{ section: string; restore: (s: Section) => Section }[]>(
    []
  )
  const [undoable, setUndoable] = useState(0)

  useEffect(() => {
    const resize = () =>
      setSize({ width: window.innerWidth, height: window.innerHeight })
    window.addEventListener("resize", resize)
    return () => window.removeEventListener("resize", resize)
  }, [])

  // ------------------------------------------------------ what is on screen
  const opened = recording.sections.find((s) => s.id === openId)
  const { loop } = p
  const covered =
    !!opened &&
    (!loop || (loop[0] >= opened.start - 0.15 && loop[1] <= opened.end + 0.15))
  const section = covered ? opened : undefined
  const chosen = !section && loop ? loop : undefined
  const job = section && jobs[section.id]
  const take = section?.model ? section.takes[section.model] : undefined
  const notation = useMemo(() => section && notationOf(section), [section])
  const chords = take?.chords ?? section?.chords
  const symbols = !section?.chordsHidden
  const transpose = section ? (transpositions[section.id] ?? 0) : 0
  const homeKey = useMemo(
    () =>
      take
        ? (parseKey(notation?.key) ?? detectKey(take.notes))
        : parseKey("C major")!,
    [take, notation?.key]
  )
  const musicKey = useMemo(
    () => (transpose ? transposeKey(homeKey, transpose) : homeKey),
    [homeKey, transpose]
  )
  const score = useMemo(
    () =>
      section && take
        ? scoreTake(take, section.start, section.end, {
            notation,
            chords: symbols
              ? chords?.map((c) => ({
                  ...c,
                  symbol: transposeSymbol(c.symbol, transpose, musicKey),
                }))
              : undefined,
            title: recording.title,
            transpose,
            key: musicKey,
          })
        : undefined,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      take,
      section?.start,
      section?.end,
      notation,
      chords,
      symbols,
      transpose,
      musicKey,
      recording.title,
    ]
  )
  const grid = score?.grid
  useEffect(() => {
    if (!take || !grid) return player.setNotes([], [], 0)
    player.setNotes(
      pedalled(take.notes, take.pedals),
      grid.tracked
        ? grid.beats.map((time, i) => ({
            time,
            strong:
              (((i - grid.origin) % grid.meter) + grid.meter) % grid.meter ===
              0,
          }))
        : [],
      transpose
    )
  }, [take, grid, transpose])

  // A walking bass and swing hi-hat over the chords, for bass practice mode.
  useEffect(() => {
    const line = walkingBass(chords, grid)
    player.setBass(
      transpose ? line.map((n) => ({ ...n, pitch: n.pitch + transpose })) : line,
      swingHats(chords, grid)
    )
  }, [chords, grid, transpose])

  // The recording can't play notes Claude wrote, so the piano takes over.
  const rewritten = take?.rewrite && section ? section.id + section.model : ""
  const wasRewritten = useRef("")
  useEffect(() => {
    const before = wasRewritten.current
    wasRewritten.current = rewritten
    if (rewritten && rewritten !== before) player.setSound("piano")
    if (!rewritten && before && !transpose) player.setSound("recording")
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rewritten])

  const range = useMemo(
    () => span(take?.notes.map((n) => n.pitch + transpose) ?? []),
    [take, transpose]
  )
  const selection = useMemo(
    () =>
      section && picked.section === section.id && picked.ids.length
        ? new Set(picked.ids)
        : none,
    [picked, section]
  )

  // Marks belong to one reply at a time, the newest unless you pick another.
  const saved = section?.messages
  const messages = useMemo(() => saved ?? [], [saved])
  const marked = messages.filter((m) => m.overlays?.length && !m.cleared)
  const own = shownFor.section === section?.id ? shownFor : {}
  const shown = !marks
    ? undefined
    : (marked.find((m) => m.id === own.message) ?? marked.at(-1))
  const overlays = useMemo(
    () =>
      take && shown?.overlays
        ? shown.overlays
            .map((o) => carry(o, take.notes, drawnOn(shown, section)))
            .filter((o) => o.range || o.notes.length)
        : [],
    [shown, take, section]
  )
  const focus =
    pointing?.overlay ??
    (overlays.some((o) => o.id === own.focus) ? own.focus : undefined)
  const focused = overlays.find((o) => o.id === own.focus)
  const from = drawnOn(shown, section)
  const lit = useMemo(() => {
    if (!take || !pointing || pointing.overlay) return
    if (pointing.notes) {
      const carried = carry(
        { id: "", label: "", tint: "blue", notes: pointing.notes },
        take.notes,
        from
      )
      return new Set(carried.notes)
    }
    const [a, b] = pointing.range!
    const slack = b - a < 0.1 ? 0.12 : 0.03
    return new Set(
      take.notes
        .filter((n) => n.start >= a - slack && n.start <= b + slack - 0.03)
        .map((n) => n.id)
    )
  }, [pointing, take, from])

  const select = useCallback(
    (ids: string[], add?: boolean) =>
      setPicked((old) => {
        const same = old.section === section?.id ? old.ids : []
        return {
          section: section?.id,
          ids: add
            ? [
                ...same.filter((i) => !ids.includes(i)),
                ...ids.filter((i) => !same.includes(i)),
              ]
            : ids,
        }
      }),
    [section?.id]
  )
  /** Go to the notes, in the version they were written for if need be. */
  const visit = useCallback(
    (overlay: Overlay, message?: Message) => {
      if (!section || !take) return []
      const own = drawnOn(message, section)
      const { notes } = carry(overlay, take.notes, own)
      let first = firstNote({ ...overlay, notes }, take.notes)
      if (first) {
        player.cueNote(first)
        return notes
      }
      first = own && firstNote(overlay, own)
      if (!first) return []
      patchSection(recording.id, section.id, (s) => ({
        ...s,
        model: message!.model,
      }))
      player.cueNote(first)
      return overlay.notes
    },
    [recording.id, section, take]
  )
  const showMessage = useCallback(
    (message: string, target?: string) => {
      showMarks(true)
      setShown({ section: section?.id, message, focus: target })
      setPointing(undefined)
      if (section) restoreMarks(recording.id, section.id, message)
      const from = messages.find((m) => m.id === message)
      const overlay = from?.overlays?.find((o) => o.id === target)
      if (!from || !overlay || !take || !section) return
      if (overlay.range) return player.cue(overlay.range[0])
      visit(overlay, from)
    },
    [section, recording.id, messages, take, showMarks, visit]
  )
  const point = useCallback(
    (target?: Pointing, open?: boolean) => {
      if (!open) return setPointing(target)
      setPointing(undefined)
      if (target?.range && section) {
        const [a, b] = [
          Math.max(section.start, target.range[0]),
          Math.min(section.end, target.range[1]),
        ]
        if (b - a > 0.15) player.setLoop([a, b])
        player.cue(a)
      }
      if (target?.notes && take) {
        const mark: Overlay = {
          id: "",
          label: "",
          tint: "blue",
          notes: target.notes,
        }
        select(
          visit(
            mark,
            messages.find((m) => m.id === target.message)
          )
        )
      }
    },
    [section, take, select, visit, messages]
  )

  // --------------------------------------------------------------- actions
  const start = async (id: ModelId = model) => {
    if (!loop) return
    return transcribe(recording.id, { start: loop[0], end: loop[1] }, id)
  }
  const question = async (text: string, prompt?: string) => {
    const about = [...selection]
    let id = section?.id
    if (!id || !take) id = await start()
    if (!id) return
    setShown({})
    showMarks(true)
    setPicked({ ids: [] })
    void ask(recording.id, id, text, { about, prompt })
  }
  const write = () => {
    if (!chat) set("chat", true)
    setTimeout(
      () =>
        document.querySelector<HTMLTextAreaElement>(".chat textarea")?.focus(),
      60
    )
  }
  const freshChat = () => {
    if (section && messages.length) newChat(recording.id, section.id)
    setShown({})
    setPointing(undefined)
    write()
  }
  const remember = (restore: (s: Section) => Section) => {
    if (!section) return
    undo.current.push({ section: section.id, restore })
    setUndoable(undo.current.length)
  }
  const edit = (change: (n: Note) => Note | undefined) => {
    const id = section?.model
    if (!id || !take || !selection.size) return
    if (take.rewrite && asks[section.id])
      return say("Claude is still writing this version. Edit it in a moment.")
    remember((s) => ({ ...s, takes: { ...s.takes, [id]: take } }))
    const notes = take.notes.flatMap((n) =>
      selection.has(n.id) ? (change(n) ?? []) : n
    )
    patchSection(recording.id, section.id, (s) => ({
      ...s,
      takes: { ...s.takes, [id]: { ...take, notes, edited: true } },
    }))
  }
  const revert = () => {
    const last = undo.current.pop()
    setUndoable(undo.current.length)
    if (!last) return
    patchSection(recording.id, last.section, last.restore)
  }
  const wipeMarks = () => {
    if (!section || !marked.length) return
    const ids = marked.map((m) => m.id)
    const bring = (list: Message[]) =>
      list.map((m) => (ids.includes(m.id) ? { ...m, cleared: undefined } : m))
    remember((s) => ({
      ...s,
      messages: bring(s.messages),
      chats: s.chats?.map((c) => ({ ...c, messages: bring(c.messages) })),
    }))
    clearMarks(recording.id, section.id)
    setShown({})
    setPointing(undefined)
  }
  const wipeChords = () => {
    const id = section?.model
    if (!id || !take || !chords?.length) return
    const put = (value?: Section["chords"]) => (s: Section) =>
      take.rewrite
        ? {
            ...s,
            takes: { ...s.takes, [id]: { ...s.takes[id]!, chords: value } },
          }
        : { ...s, chords: value }
    remember(put(take.rewrite ? take.chords : chords))
    // A version without its own symbols would show the recording's again.
    patchSection(recording.id, section.id, put(take.rewrite ? [] : undefined))
  }
  const deleteVersion = () => {
    const id = section?.model
    if (!id || !take?.rewrite) return
    const { from } = take.rewrite
    remember((s) => ({ ...s, model: id, takes: { ...s.takes, [id]: take } }))
    patchSection(recording.id, section.id, (s) => {
      const takes = { ...s.takes }
      delete takes[id]
      return { ...s, model: from, takes }
    })
  }
  const layerMenu = async () => {
    const id = await window.shed.menu([
      {
        label: "Show Claude’s Marks",
        id: "marks",
        accelerator: "O",
        checked: marks && !!marked.length,
        enabled: !!marked.length,
      },
      {
        label: "Show Chord Symbols",
        id: "chords",
        checked: symbols && !!chords?.length,
        enabled: !!chords?.length,
      },
      { label: "-" },
      { label: "Clear Marks", id: "clear", enabled: !!marked.length },
      {
        label: "Clear Chord Symbols",
        id: "clearchords",
        enabled: !!chords?.length,
      },
    ])
    if (id === "marks") showMarks(!marks)
    if (id === "chords" && section)
      patchSection(recording.id, section.id, (s) => ({
        ...s,
        chordsHidden: symbols || undefined,
      }))
    if (id === "clear") wipeMarks()
    if (id === "clearchords") wipeChords()
  }
  const hand = (h: "L" | "R") => edit((n) => ({ ...n, hand: h }))
  const remove = () => {
    edit(() => undefined)
    select([])
  }
  const loopNotes = (notes: Note[]) => {
    if (!section || !notes.length) return
    const a = Math.min(...notes.map((n) => n.start)) - 0.05
    const b = Math.max(...notes.map((n) => n.end)) + 0.1
    player.setLoop([
      Math.max(section.start, a),
      Math.min(section.end, Math.max(b, a + 0.4)),
    ])
    player.cue(a)
  }
  const loopRange = ([a, b]: [number, number]) => {
    if (!section) return
    // A single moment is heard with what leads into it and what follows.
    const [from, to] = b - a < 0.4 ? [a - 0.5, b + 1] : [a, b]
    const start = Math.max(section.start, from)
    player.setLoop([start, Math.min(section.end, to)])
    player.cue(start)
  }
  const noteMenu = async () => {
    const chosen = take?.notes.filter((n) => selection.has(n.id)) ?? []
    const id = await window.shed.menu([
      {
        label: "Ask About These Notes",
        id: "ask",
        enabled: !asks[section?.id ?? ""],
      },
      { label: "Loop These Notes", id: "loop" },
      { label: "-" },
      { label: "Play with Left Hand", id: "L", accelerator: "H" },
      { label: "Play with Right Hand", id: "R" },
      { label: "Move Up a Semitone", id: "up", accelerator: "Up" },
      { label: "Move Down a Semitone", id: "down", accelerator: "Down" },
      { label: "-" },
      { label: "Delete", id: "delete", accelerator: "Backspace" },
    ])
    if (id === "ask") write()
    if (id === "loop") loopNotes(chosen)
    if (id === "L" || id === "R") hand(id)
    if (id === "up") edit((n) => ({ ...n, pitch: Math.min(108, n.pitch + 1) }))
    if (id === "down") edit((n) => ({ ...n, pitch: Math.max(21, n.pitch - 1) }))
    if (id === "delete") remove()
  }
  const exportAs = async (kind: string) => {
    if (!section || !take || !score)
      return say("Transcribe a passage first, then export it.")
    const name =
      recording.title +
      " " +
      section.name.replaceAll(":", ".").replaceAll(" – ", "-") +
      (take.rewrite ? " " + take.rewrite.title : "")
    try {
      if (kind === "midi")
        await window.shed.export(
          name + ".mid",
          writeMidi(take, section.start, {
            tempo: score.tempo,
            transpose,
            name: recording.title,
          })
        )
      if (kind === "musicxml")
        await window.shed.export(
          name + ".musicxml",
          new TextEncoder().encode(score.xml)
        )
      if (kind === "pdf") {
        const pages = await engraveSvg(score.xml, {
          width: 720,
          scale: 40,
          paged: true,
        })
        const sheet = document.createElement("div")
        sheet.id = "print"
        const title = document.createElement("h1")
        title.textContent = recording.title
        const byline = document.createElement("p")
        byline.textContent = [recording.artist, section.name]
          .filter(Boolean)
          .join(" · ")
        sheet.append(title, byline)
        for (const svg of pages) sheet.insertAdjacentHTML("beforeend", svg)
        document.body.append(sheet)
        try {
          await window.shed.print(name + ".pdf")
        } finally {
          sheet.remove()
        }
      }
    } catch (error) {
      say(error)
    }
  }

  // -------------------------------------------------------------- keyboard
  const tabbed = useRef(false)
  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  const command = useRef<(c: string) => void>(() => {})
  useLayoutEffect(() => {
    command.current = (c) => {
      if (["midi", "musicxml", "pdf"].includes(c)) void exportAs(c)
      if (c === "newchat") freshChat()
      if (c === "clearmarks") wipeMarks()
    }
    keys.current = (e) => {
      const target = e.target as HTMLElement
      if (
        e.isComposing ||
        e.defaultPrevented ||
        document.querySelector("dialog:modal")
      )
        return
      if (target.matches("input, textarea")) return
      const { key } = e
      if (e.metaKey && key === "Enter" && chosen) {
        e.preventDefault()
        return void start()
      }
      if (e.metaKey && key === "z") {
        e.preventDefault()
        return revert()
      }
      if (e.metaKey && key === "a" && take) {
        e.preventDefault()
        return select(take.notes.map((n) => n.id))
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (target.matches("[role=separator]") && key.startsWith("Arrow")) return
      const nudge = e.shiftKey ? 0.5 : 2
      const actions: Record<string, () => void> = {
        " ": () => player.flip(e.shiftKey),
        ArrowLeft: () => player.seek(player.time - nudge),
        ArrowRight: () => player.seek(player.time + nudge),
        Enter: () => player.replay(),
        p: () => player.cue(player.time),
        r: () => setTool((t) => (t === "scrub" ? "select" : "scrub")),
        o: () => marked.length && showMarks(!marks),
        "[": () => {
          const end =
            player.loop?.[1] ?? Math.min(recording.duration, player.time + 8)
          player.setLoop([Math.min(player.time, end - 0.3), end])
        },
        "]": () => {
          const from = player.loop?.[0] ?? Math.max(0, player.time - 8)
          player.setLoop([from, Math.max(from + 0.3, player.time)])
        },
        l: () => player.toggle("looping"),
        m: () => grid?.tracked && player.toggle("metronome"),
        b: () => chords?.length && player.toggle("bass"),
        k: () => setStrip((v) => !v),
        "-": () => player.setRate(player.rate - 0.05),
        "=": () => player.setRate(player.rate + 0.05),
        "0": () => player.setRate(1),
        s: () => {
          if (!take || transpose) return
          const order = ["recording", "both", "piano"] as const
          player.setSound(order[(order.indexOf(player.sound) + 1) % 3])
        },
        Escape: () => {
          if (selection.size) select([])
          else if (own.focus) setShown({ ...own, focus: undefined })
          else if (section && player.loop)
            player.setLoop([section.start, section.end])
          else player.setLoop(null)
        },
        ...(selection.size > 0 && {
          Backspace: remove,
          Delete: remove,
          ArrowUp: () =>
            edit((n) => ({ ...n, pitch: Math.min(108, n.pitch + 1) })),
          ArrowDown: () =>
            edit((n) => ({ ...n, pitch: Math.max(21, n.pitch - 1) })),
          h: () => edit((n) => ({ ...n, hand: n.hand === "L" ? "R" : "L" })),
        }),
      }
      // Space and Return press a button only when Tab brought you to it.
      if (
        (key === " " || key === "Enter") &&
        tabbed.current &&
        target.matches("button")
      )
        return
      const action = actions[key.length === 1 ? key.toLowerCase() : key]
      if (!action) return
      e.preventDefault()
      if (!e.repeat || /Arrow|[-=]/.test(key)) action()
    }
  })
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "Tab") tabbed.current = true
      keys.current(e)
    }
    const press = () => (tabbed.current = false)
    window.addEventListener("pointerdown", press, true)
    const fresh = () => command.current("newchat")
    window.addEventListener("newchat", fresh)
    const clear = () => command.current("clearmarks")
    window.addEventListener("clearmarks", clear)
    window.addEventListener("keydown", down)
    const off = window.shed.on((e) => {
      if (e.type === "command") command.current(String(e.command))
    })
    return () => {
      window.removeEventListener("pointerdown", press, true)
      window.removeEventListener("newchat", fresh)
      window.removeEventListener("clearmarks", clear)
      window.removeEventListener("keydown", down)
      off()
    }
  }, [])

  // ---------------------------------------------------------------- layout
  const chatMax = Math.min(620, size.width * 0.48)
  const chatSize = Math.max(330, Math.min(chatMax, chatWidth))
  const waveMax = Math.max(150, size.height - 360)
  const waveSize = Math.max(120, Math.min(waveMax, waveHeight))
  const walk = (by: number) => {
    if (!shown) return
    const at = overlays.findIndex((o) => o.id === own.focus)
    const next = overlays[(at + by + overlays.length) % overlays.length]
    if (next) showMessage(shown.id, next.id)
  }

  return (
    <div className="workspace">
      <div className="stage">
        <section className="music" aria-label="Music">
          {take && section && score && (
            <Toolbar
              recording={recording}
              section={section}
              labels={labels}
              setLabels={setLabels}
              score={score}
              keyboard={strip}
              setKeyboard={setStrip}
              marks={marked.length ? marks : undefined}
              setMarks={showMarks}
              chords={!!chords?.length}
              onLayers={() => void layerMenu()}
              onDeleteVersion={deleteVersion}
              undoable={undoable > 0}
              onUndo={revert}
              onExport={(k) => void exportAs(k)}
            />
          )}
          {take && section && score ? (
            <>
              <div className="view">
                {view === "sheet" ? (
                  <Sheet
                    score={score}
                    notes={take.notes}
                    overlays={overlays}
                    focus={focus}
                    selection={selection}
                    lit={lit}
                    onSelect={select}
                    onFocus={(id) => shown && showMessage(shown.id, id)}
                    onMenu={() => void noteMenu()}
                  />
                ) : (
                  <Roll
                    key={section.id + view}
                    falling={view === "falling"}
                    notes={take.notes}
                    start={section.start}
                    end={section.end}
                    grid={score.grid}
                    chords={chords}
                    symbols={symbols}
                    overlays={overlays}
                    focus={focus}
                    labels={labels}
                    range={range}
                    transpose={transpose}
                    musicKey={musicKey}
                    selection={selection}
                    lit={lit}
                    onSelect={select}
                    onFocus={(id) => shown && showMessage(shown.id, id)}
                    onMenu={() => void noteMenu()}
                  />
                )}
                {!take.notes.length && (
                  <p className="hint over">
                    No piano notes were found here. Try the other model, or a
                    different passage.
                  </p>
                )}
              </div>
              {focused && shown && (
                <div className="lesson" data-tint={focused.tint} role="status">
                  <i />
                  <div>
                    <b>{focused.label}</b>
                    {focused.detail && <p>{focused.detail}</p>}
                  </div>
                  <span className="lesson-tools">
                    <button
                      className="icon-button"
                      aria-label="Loop this mark"
                      title="Loop this"
                      onClick={() => {
                        if (focused.range) loopRange(focused.range)
                        else
                          loopNotes(
                            take.notes.filter((n) =>
                              focused.notes.includes(n.id)
                            )
                          )
                        void player.play()
                      }}
                    >
                      <Icon icon={RepeatIcon} size={15} />
                    </button>
                    {overlays.length > 1 && (
                      <>
                        <button
                          className="icon-button"
                          aria-label="Previous mark"
                          onClick={() => walk(-1)}
                        >
                          <Icon
                            icon={ArrowLeft01Icon}
                            size={15}
                            strokeWidth={2}
                          />
                        </button>
                        <small>
                          {overlays.indexOf(focused) + 1} of {overlays.length}
                        </small>
                        <button
                          className="icon-button"
                          aria-label="Next mark"
                          onClick={() => walk(1)}
                        >
                          <Icon
                            icon={ArrowRight01Icon}
                            size={15}
                            strokeWidth={2}
                          />
                        </button>
                      </>
                    )}
                    <button
                      className="icon-button"
                      aria-label="Close mark"
                      onClick={() => showMessage(shown.id)}
                    >
                      <Icon icon={Cancel01Icon} size={14} />
                    </button>
                  </span>
                </div>
              )}
              {strip && (
                <Piano
                  notes={take.notes}
                  range={range}
                  transpose={transpose}
                  overlays={
                    focus ? overlays.filter((o) => o.id === focus) : overlays
                  }
                  selection={selection}
                  gutter={view === "falling" ? 74 : 0}
                  musicKey={musicKey}
                />
              )}
            </>
          ) : job ? (
            <div className="prompt">
              {job.error ? (
                <>
                  <Icon icon={AlertCircleIcon} size={24} />
                  <h2>Couldn’t transcribe this passage</h2>
                  <p>{job.error}</p>
                  <div className="row">
                    <button
                      onClick={() => dismissJob(recording.id, job.section)}
                    >
                      Dismiss
                    </button>
                    <button
                      className="solid"
                      onClick={() =>
                        void transcribe(
                          recording.id,
                          { section: job.section },
                          job.model
                        )
                      }
                    >
                      Try again
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="listening" aria-hidden>
                    {Array.from({ length: 13 }, (_, i) => (
                      <i key={i} style={{ "--i": i } as React.CSSProperties} />
                    ))}
                  </div>
                  <h2>{stages[job.stage] ?? "Transcribing"}</h2>
                  <p>{MODELS[job.model].name} is working on this Mac.</p>
                  <progress value={job.value || undefined} />
                </>
              )}
            </div>
          ) : chosen ? (
            <div className="prompt">
              <span className="big">
                {(chosen[1] - chosen[0]).toFixed(1)}
                <small>seconds</small>
              </span>
              <p>
                {clock(chosen[0], true)} to {clock(chosen[1], true)}. Drag
                either edge to adjust, and loop it until you’re sure.
              </p>
              {engine.ready ? (
                <>
                  <div
                    className="model-choice"
                    role="radiogroup"
                    aria-label="Transcription model"
                  >
                    {(Object.keys(MODELS) as ModelId[]).map((id) => (
                      <button
                        key={id}
                        role="radio"
                        aria-checked={model === id}
                        onClick={() => set("model", id)}
                      >
                        <b>{MODELS[id].name}</b>
                        <small>{MODELS[id].detail}</small>
                      </button>
                    ))}
                  </div>
                  <button
                    className="solid large"
                    disabled={chosen[1] - chosen[0] > LONGEST}
                    onClick={() => void start()}
                  >
                    <Icon icon={MusicNote03Icon} size={17} />
                    Transcribe <kbd>⌘↵</kbd>
                  </button>
                  <button
                    className="quiet-button"
                    onClick={() => player.setLoop(null)}
                  >
                    Clear selection <kbd>Esc</kbd>
                  </button>
                  {chosen[1] - chosen[0] > LONGEST && (
                    <small className="faint">
                      Choose three minutes or less.
                    </small>
                  )}
                </>
              ) : (
                <Setup />
              )}
            </div>
          ) : (
            <div className="prompt">
              {recording.cover && (
                <img
                  className="sleeve"
                  alt=""
                  src={"shed://library/" + recording.id + "/" + recording.cover}
                />
              )}
              <h2>Find the part you want to steal</h2>
              <p>
                {tool === "select"
                  ? "Drag across the waveform below."
                  : "Play until something catches your ear, then select it on the waveform."}{" "}
                Or tap <kbd>[</kbd> and <kbd>]</kbd> while you listen.
              </p>
              {tool === "scrub" && (
                <button
                  className="solid large"
                  onClick={() => setTool("select")}
                >
                  Select a passage <kbd>R</kbd>
                </button>
              )}
              {!engine.ready && <Setup />}
            </div>
          )}
        </section>
        <Divider
          axis="horizontal"
          label="Resize waveform"
          value={waveSize}
          min={120}
          max={waveMax}
          initial={176}
          change={(n) => set("waveHeight", n)}
        />
        <section
          className="dock"
          aria-label="Recording"
          style={{ height: waveSize }}
        >
          <Transport
            tool={tool}
            onTool={setTool}
            duration={recording.duration}
            transcribed={!!take}
            beats={!!grid?.tracked}
            chords={!!chords?.length}
            transpose={transpose}
            onTranspose={(n) => {
              if (!section) return
              setTranspositions((t) => ({ ...t, [section.id]: n }))
              if (!n && transpose)
                player.setSound(rewritten ? "piano" : "recording")
            }}
          />
          <Waveform
            recording={recording}
            section={section?.id}
            loop={loop}
            tool={tool}
            onOpen={(id) => openSection(recording.id, id)}
          />
        </section>
      </div>
      {chat && (
        <>
          <Divider
            axis="vertical"
            label="Resize chat"
            value={chatSize}
            min={330}
            max={chatMax}
            initial={384}
            change={(n) => set("chatWidth", n)}
          />
          <div className="chat-pane" style={{ width: chatSize }}>
            <Chat
              key={section?.id ?? "none"}
              messages={messages}
              chats={section?.chats ?? []}
              onNew={freshChat}
              onOpen={(id) => {
                if (section) openChat(recording.id, section.id, id)
                setShown({})
                showMarks(true)
              }}
              onDelete={() => section && deleteChat(recording.id, section.id)}
              running={section && asks[section.id]}
              ready={
                !!section || (!!chosen && chosen[1] - chosen[0] <= LONGEST)
              }
              waiting={!!job && !job.error}
              selected={[...selection]}
              shown={shown?.id}
              section={section}
              onTake={(id) =>
                section &&
                patchSection(recording.id, section.id, (s) => ({
                  ...s,
                  model: id,
                }))
              }
              focus={own.focus}
              point={point}
              onShow={(id) => shown?.id !== id && showMessage(id)}
              onFocus={showMessage}
              onClearSelection={() => select([])}
              onAsk={(text, prompt) => void question(text, prompt)}
              onStop={() => section && stopAsking(section.id)}
            />
          </div>
        </>
      )}
    </div>
  )
}

function Toolbar({
  recording,
  section,
  labels,
  setLabels,
  score,
  keyboard,
  setKeyboard,
  marks,
  setMarks,
  chords,
  onLayers,
  onDeleteVersion,
  undoable,
  onUndo,
  onExport,
}: {
  recording: Recording
  section: Section
  labels: Labels
  setLabels: (l: Labels) => void
  score: NonNullable<ReturnType<typeof scoreTake>>
  keyboard: boolean
  setKeyboard: (v: boolean) => void
  /** Undefined while Claude has not drawn anything. */
  marks?: boolean
  setMarks: (v: boolean) => void
  chords: boolean
  onLayers: () => void
  onDeleteVersion: () => void
  undoable: boolean
  onUndo: () => void
  onExport: (kind: string) => void
}) {
  const { view } = useSettings()
  const jobs = useStore((s) => s.jobs)
  const model = section.model!
  const { rewrite } = section.takes[model]!
  const asking = useStore((s) => !!s.asks[section.id])
  const job = jobs[section.id]
  const write = (change: Notation) =>
    patchSection(recording.id, section.id, (s) => notate(s, model, change))
  return (
    <div className="toolbar">
      <div className="segments" role="radiogroup" aria-label="View">
        {(["across", "falling", "sheet"] as const).map((v, i) => (
          <button
            key={v}
            role="radio"
            aria-checked={view === v}
            title={`${["Notes across", "Notes falling", "Sheet music"][i]} (⌘${i + 1})`}
            onClick={() => set("view", v)}
          >
            {["Across", "Falling", "Sheet"][i]}
          </button>
        ))}
      </div>
      <button
        className="menu-button"
        title={
          rewrite
            ? "Claude’s version. The original transcription is in this menu."
            : "Which transcription to show"
        }
        onClick={async () => {
          const versions = (Object.keys(section.takes) as TakeId[]).filter(
            (t) => section.takes[t]?.rewrite
          )
          const id = await window.shed.menu([
            ...(versions.length
              ? [{ label: "Original Transcription", header: true }]
              : []),
            ...(Object.keys(MODELS) as ModelId[]).map((m) => ({
              label: section.takes[m]
                ? MODELS[m].name
                : "Transcribe with " + MODELS[m].name,
              sublabel: section.takes[m]
                ? section.takes[m].notes.length + " notes"
                : MODELS[m].detail,
              id: m,
              checked: m === model,
            })),
            ...(versions.length
              ? [
                  { label: "-" },
                  { label: "Claude’s Versions", header: true },
                  ...versions.map((v) => ({
                    label: takeName(section, v),
                    sublabel:
                      section.takes[v]!.rewrite!.detail ??
                      section.takes[v]!.notes.length + " notes",
                    id: v,
                    checked: v === model,
                  })),
                ]
              : []),
            ...(rewrite
              ? [
                  { label: "-" },
                  {
                    label: "Delete This Version",
                    id: "delete",
                    enabled: !asking,
                  },
                ]
              : []),
          ])
          if (id === "delete") return onDeleteVersion()
          if (!id || id === model) return
          if (section.takes[id as TakeId])
            patchSection(recording.id, section.id, (s) => ({
              ...s,
              model: id as TakeId,
            }))
          else
            void transcribe(
              recording.id,
              { section: section.id },
              id as ModelId
            )
        }}
      >
        {job && !job.error ? <i className="spinner" /> : null}
        <span className="take-name">
          {job && !job.error
            ? MODELS[job.model].name
            : takeName(section, model)}
        </span>
        <Icon icon={ArrowDown01Icon} size={12} strokeWidth={2} />
      </button>
      {job?.error && (
        <button
          className="menu-button problem"
          title={job.error}
          onClick={() => dismissJob(recording.id, section.id)}
        >
          <Icon icon={AlertCircleIcon} size={14} />
          <span>{MODELS[job.model].name} failed</span>
        </button>
      )}
      <button
        className="menu-button"
        title="Key, metre and rhythm"
        onClick={async () => {
          const n = notationOf(section) ?? {}
          const keyItem = (k: string, minor: boolean) => ({
            label: flat(k) + (minor ? " Minor" : " Major"),
            id: "key:" + k + (minor ? " minor" : " major"),
            checked: score.key.name === k + (minor ? " minor" : " major"),
          })
          const id = await window.shed.menu([
            {
              label: "Key",
              children: [
                { label: "Detect Automatically", id: "key:", checked: !n.key },
                { label: "-" },
                ...MAJOR_KEYS.map((k) => keyItem(k, false)),
                { label: "-" },
                ...MINOR_KEYS.map((k) => keyItem(k, true)),
              ],
            },
            {
              label: "Metre",
              children: [
                {
                  label: "Detect Automatically",
                  id: "meter:",
                  checked: !n.meter,
                },
                { label: "-" },
                ...[2, 3, 4, 5, 6, 7].map((m) => ({
                  label: m + "/4",
                  id: "meter:" + m,
                  checked: score.meter === m,
                })),
              ],
            },
            {
              label: "Rhythm",
              children: [
                {
                  label: "Detect Automatically",
                  id: "swing:",
                  checked: n.swing === undefined,
                },
                { label: "Swing", id: "swing:yes", checked: score.swing },
                { label: "Straight", id: "swing:no", checked: !score.swing },
              ],
            },
            { label: "-" },
            { label: "Move Barlines One Beat Earlier", id: "shift:-1" },
            { label: "Move Barlines One Beat Later", id: "shift:1" },
            {
              label: "Twice as Many Beats",
              id: "pulse:2",
              checked: n.pulse === 2,
            },
            {
              label: "Half as Many Beats",
              id: "pulse:0.5",
              checked: n.pulse === 0.5,
            },
          ])
          if (!id) return
          const [kind, value] = id.split(":")
          if (kind === "key") write({ key: value || undefined })
          if (kind === "meter")
            write({ meter: value ? Number(value) : undefined, shift: 0 })
          if (kind === "swing")
            write({ swing: value ? value === "yes" : undefined })
          if (kind === "shift") write({ shift: (n.shift ?? 0) + Number(value) })
          if (kind === "pulse")
            write({
              pulse: n.pulse === Number(value) ? undefined : Number(value),
            })
        }}
      >
        <Icon icon={SlidersHorizontalIcon} size={14} />
        <span>
          {flat(score.key.name)}
          <small>
            {score.meter}/4 ·{" "}
            {score.grid.tracked
              ? Math.round(score.tempo) + " bpm"
              : "free time"}
          </small>
        </span>
      </button>
      <span className="spacer" />
      {undoable && (
        <button
          className="icon-button"
          aria-label="Undo"
          title="Undo (⌘Z)"
          onClick={onUndo}
        >
          <Icon icon={Undo02Icon} size={16} />
        </button>
      )}
      {marks !== undefined && (
        <button
          className="menu-button marks-toggle"
          aria-pressed={marks}
          title={(marks ? "Hide" : "Show") + " Claude’s marks on the music (O)"}
          onClick={() => setMarks(!marks)}
        >
          <Icon icon={marks ? ViewIcon : ViewOffIcon} size={16} />
          <span>Marks</span>
        </button>
      )}
      {(marks !== undefined || chords) && (
        <button
          className="menu-button layers"
          aria-label="Marks and chord symbols"
          title="Show, hide or clear what Claude put on the music"
          onClick={onLayers}
        >
          {marks === undefined && <span>Chords</span>}
          <Icon icon={ArrowDown01Icon} size={12} strokeWidth={2} />
        </button>
      )}
      {view !== "sheet" && (
        <button
          className="icon-button"
          aria-label="Note labels"
          title="Note labels"
          onClick={async () => {
            const id = await window.shed.menu([
              { label: "Note Names", id: "names", checked: labels === "names" },
              {
                label: "Chord Degrees",
                sublabel: chords
                  ? undefined
                  : "Ask Claude for the changes first",
                id: "degrees",
                checked: labels === "degrees",
                enabled: chords,
              },
              { label: "No Labels", id: "off", checked: labels === "off" },
            ])
            if (id) setLabels(id as Labels)
          }}
        >
          <Icon icon={Tag01Icon} size={16} />
        </button>
      )}
      <button
        className="icon-button"
        aria-label="Piano keyboard"
        aria-pressed={keyboard}
        title="Piano keyboard (K)"
        onClick={() => setKeyboard(!keyboard)}
      >
        <Icon icon={KeyboardIcon} size={16} />
      </button>
      <button
        className="icon-button"
        aria-label="Export"
        title="Export"
        onClick={async () => {
          const id = await window.shed.menu([
            { label: "Export MIDI…", id: "midi", accelerator: "Cmd+Shift+E" },
            { label: "Export MusicXML…", id: "musicxml" },
            { label: "Export PDF…", id: "pdf", accelerator: "Cmd+Shift+P" },
          ])
          if (id) onExport(id)
        }}
      >
        <Icon icon={Share03Icon} size={16} />
      </button>
    </div>
  )
}

/** The keyboard, with a line naming what sounds and what you are holding. */
function Piano({
  musicKey,
  ...props
}: React.ComponentProps<typeof Keyboard> & {
  musicKey: ReturnType<typeof detectKey>
}) {
  const { notes, transpose, selection } = props
  const heard = useRef<HTMLSpanElement>(null)
  const held = useHeldKeys()
  const device = usePianoName()
  useEffect(() => {
    const show = () => {
      if (!heard.current) return
      // Paused right on a chord, name the chord and not the one ending there.
      const now = player.time + (player.playing ? 0 : 0.06)
      const active =
        !player.playing && selection.size
          ? notes.filter((n) => selection.has(n.id))
          : notes.filter((n) => now >= n.start - 0.01 && now < n.end)
      const pitches = [...new Set(active.map((n) => n.pitch + transpose))].sort(
        (a, b) => a - b
      )
      const chord = nameChord(pitches, musicKey)
      const text = pitches
        .slice(0, 9)
        .map((n) => noteName(n, musicKey, false))
        .join(" ")
      const next = [chord && pretty(chord), text].filter(Boolean).join("   ")
      if (heard.current.textContent !== next) heard.current.textContent = next
    }
    show()
    const timer = setInterval(show, 90)
    return () => clearInterval(timer)
  }, [notes, transpose, selection, musicKey])
  const mine = [...held].sort((a, b) => a - b)
  const chord = nameChord(mine, musicKey)
  return (
    <div className="piano">
      <div className="piano-caption">
        <span ref={heard} />
        {device && (
          <span className="mine">
            {mine.length
              ? [
                  chord && pretty(chord),
                  mine.map((n) => noteName(n, musicKey, false)).join(" "),
                ]
                  .filter(Boolean)
                  .join("   ")
              : device}
          </span>
        )}
      </div>
      <Keyboard {...props} />
    </div>
  )
}
