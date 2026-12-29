import { useEffect, useEffectEvent, useRef, useState } from "react"
import { motion } from "motion/react"
import {
  Add01Icon,
  AlertCircleIcon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  BubbleChatAddIcon,
  Calendar03Icon,
  ChatIcon,
  CommandIcon,
  DashboardSquare01Icon,
  FileAudioIcon,
  FileMusicIcon,
  Fire02Icon,
  HeadphonesIcon,
  LayoutLeftIcon,
  LayoutRightIcon,
  LibraryBigIcon,
  Moon02Icon,
  MoreHorizontalIcon,
  MusicNote03Icon,
  RefreshIcon,
  Search01Icon,
  Settings01Icon,
  Sun03Icon,
  ViewOffIcon,
} from "@hugeicons/core-free-icons"
import { CommandMenu, type Command } from "./CommandMenu"
import { Shortcuts } from "./Shortcuts"
import { Home } from "./Home"
import { Icon } from "./Icon"
import { Library } from "./Library"
import { duration } from "./lib/practice"
import { ago, clock } from "./lib/time"
import type { Recording, Section } from "./lib/types"
import { connectPiano } from "./piano"
import { player } from "./player"
import { Practice, useStreak } from "./Practice"
import { applyTheme, set, useDark, useSettings } from "./settings"
import { SettingsWindow } from "./Preferences"
import {
  add,
  dismissImport,
  go,
  newChat,
  openSection,
  page as current,
  patch,
  patchSection,
  reload,
  removeSection,
  say,
  start,
  trash,
  travel,
  useStore,
} from "./store"
import { Study } from "./Study"

type Removal = { recording: Recording; section?: Section }

/** Click a name in the header or sidebar to change it in place. */
function Rename({
  value,
  label,
  done,
  autoFocus,
}: {
  value: string
  label: string
  done: (name?: string) => void
  autoFocus?: boolean
}) {
  return (
    <input
      key={value}
      aria-label={label}
      defaultValue={value}
      autoFocus={autoFocus}
      onFocus={(e) => autoFocus && e.target.select()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === "Escape") e.currentTarget.value = value
        if (e.key === "Escape" || e.key === "Enter") e.currentTarget.blur()
      }}
      onBlur={(e) => {
        const name = e.target.value.trim()
        if (!name) e.target.value = value
        done(name && name !== value ? name : undefined)
      }}
    />
  )
}

export function App() {
  return location.hash === "#settings" ? <SettingsRoot /> : <Main />
}
function SettingsRoot() {
  useEffect(() => {
    applyTheme()
    void connectPiano()
    return start(false)
  }, [])
  return <SettingsWindow />
}

function Main() {
  const { sidebar: docked, chat, goal } = useSettings()
  const dark = useDark()
  const loaded = useStore((s) => s.loaded)
  const recordings = useStore((s) => s.recordings)
  const page = useStore(current)
  const index = useStore((s) => s.index)
  const depth = useStore((s) => s.stack.length)
  const open = useStore((s) => s.open)
  const imports = useStore((s) => s.imports)
  const jobs = useStore((s) => s.jobs)
  const asks = useStore((s) => s.asks)
  const error = useStore((s) => s.error)
  const update = useStore((s) => s.update)
  const [palette, showPalette] = useState(false)
  const [shortcuts, showShortcuts] = useState(false)
  const [removal, setRemoval] = useState<Removal>()
  const [renaming, setRenaming] = useState<string>()
  const [refreshing, setRefreshing] = useState(false)
  const [band, setBand] = useState(false)
  const [dropping, setDropping] = useState(false)
  const depthOfDrag = useRef(0)
  const streak = useStreak()
  const recording = recordings.find((r) => r.id === page)
  // A small window can't fit three panes, so a study starts without this one.
  const [narrow, setNarrow] = useState(() => window.innerWidth < 1080)
  const [peek, setPeek] = useState(false)
  const tight = narrow && !!recording && chat
  const sidebar = tight ? peek : docked
  const toggleSidebar = () => (tight ? setPeek(!peek) : set("sidebar", !docked))
  useEffect(() => {
    const resize = () => setNarrow(window.innerWidth < 1080)
    window.addEventListener("resize", resize)
    return () => window.removeEventListener("resize", resize)
  }, [])

  useEffect(() => {
    applyTheme()
    void connectPiano()
    return start()
  }, [])

  const pick = async () => {
    const path = await window.shed.choose()
    if (path) {
      go("new")
      void add(path, band)
    }
  }
  const command = useEffectEvent((name: string) => {
    const free = ["palette", "shortcuts"].includes(name)
    if (document.querySelector("dialog:modal") && !free) return
    if (free) {
      showPalette(name === "palette" && !palette)
      showShortcuts(name === "shortcuts" && !shortcuts)
    }
    if (name === "new") go("new")
    if (name === "open") void pick()
    if (name === "sidebar") toggleSidebar()
    if (name === "chat") set("chat", !chat)
    if (name === "library") go("library")
    if (name === "newchat" && !recording)
      say("Open a recording first, then ask about it.")
    if (name === "across" || name === "falling" || name === "sheet")
      set("view", name)
    if (["midi", "musicxml", "pdf"].includes(name) && !recording)
      say("Open a transcribed passage first, then export it.")
  })
  useEffect(
    () =>
      window.shed.on((e) => {
        if (e.type === "command") command(String(e.command))
      }),
    []
  )
  const keys = useEffectEvent((e: KeyboardEvent) => {
    if (document.querySelector("dialog:modal")) return
    const typing = (e.target as HTMLElement).matches("input, textarea")
    if (e.key === "?" && !typing) {
      e.preventDefault()
      showShortcuts(true)
    }
    if (!e.metaKey) return
    if (e.key === "[" || e.key === "]") {
      e.preventDefault()
      travel(e.key === "[" ? -1 : 1)
    }
  })
  useEffect(() => {
    const down = (e: KeyboardEvent) => keys(e)
    window.addEventListener("keydown", down, true)
    return () => window.removeEventListener("keydown", down, true)
  }, [])

  // Drop anywhere. The whole window is the target.
  const dropped = useEffectEvent((data: DataTransfer) => {
    const files = [...data.files]
      .map((f) => window.shed.path(f))
      .filter(Boolean)
    const link = data.getData("text/uri-list") || data.getData("text/plain")
    if (!files.length && !/^https?:\/\//.test(link)) return
    go("new")
    if (files.length) files.forEach((path) => void add(path, band))
    else void add(link.split("\n")[0], band)
  })
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault()
    const enter = () => {
      depthOfDrag.current++
      setDropping(true)
    }
    const leave = () => {
      if (--depthOfDrag.current <= 0) {
        depthOfDrag.current = 0
        setDropping(false)
      }
    }
    const drop = (e: DragEvent) => {
      e.preventDefault()
      depthOfDrag.current = 0
      setDropping(false)
      if (e.dataTransfer) dropped(e.dataTransfer)
    }
    window.addEventListener("dragover", over)
    window.addEventListener("dragenter", enter)
    window.addEventListener("dragleave", leave)
    window.addEventListener("drop", drop)
    return () => {
      window.removeEventListener("dragover", over)
      window.removeEventListener("dragenter", enter)
      window.removeEventListener("dragleave", leave)
      window.removeEventListener("drop", drop)
    }
  }, [])

  const recordingMenu = async (r: Recording) => {
    const id = await window.shed.menu([
      { label: "Rename", id: "rename" },
      {
        label: "Playing",
        children: [
          { label: "Solo Piano", id: "solo", checked: !r.band },
          { label: "With a Band", id: "band", checked: !!r.band },
        ],
      },
      ...(r.url ? [{ label: "Open Original Page", id: "link" }] : []),
      { label: "Show in Finder", id: "reveal" },
      { label: "-" },
      { label: "Move to Trash…", id: "trash" },
    ])
    if (id === "rename") {
      if (page !== r.id && !sidebar) go(r.id)
      setRenaming(r.id)
    }
    if (id === "solo" || id === "band")
      patch(r.id, (x) => ({ ...x, band: id === "band" }))
    if (id === "link") void window.shed.openLink(r.url!)
    if (id === "reveal") void window.shed.reveal(r.id)
    if (id === "trash") setRemoval({ recording: r })
  }
  const sectionMenu = async (r: Recording, s: Section) => {
    const id = await window.shed.menu([
      { label: "Rename", id: "rename" },
      {
        label: "New Chat",
        id: "chat",
        enabled: s.messages.length > 0,
      },
      { label: "-" },
      { label: "Delete Passage…", id: "delete" },
    ])
    if (id === "rename") setRenaming(s.id)
    if (id === "chat") newChat(r.id, s.id)
    if (id === "delete") setRemoval({ recording: r, section: s })
  }

  const commands: Command[] = [
    {
      label: "New study",
      icon: Add01Icon,
      shortcut: "⌘N",
      run: () => go("new"),
      keywords: "youtube link import",
    },
    {
      label: "Open a recording",
      icon: FileAudioIcon,
      shortcut: "⌘O",
      run: () => void pick(),
      keywords: "file import",
    },
    {
      label: "Library",
      icon: LibraryBigIcon,
      shortcut: "⇧⌘K",
      run: () => go("library"),
    },
    {
      label: sidebar ? "Hide sidebar" : "Show sidebar",
      icon: LayoutLeftIcon,
      shortcut: "⌘S",
      run: toggleSidebar,
    },
    {
      label: "Practice",
      icon: Calendar03Icon,
      run: () => go("practice"),
      keywords: "streak time goal tracker",
    },
    ...(recording
      ? [
          {
            label: "Notes across",
            icon: DashboardSquare01Icon,
            shortcut: "⌘1",
            run: () => set("view", "across"),
            keywords: "midi piano roll left right",
          },
          {
            label: "Notes falling",
            icon: DashboardSquare01Icon,
            shortcut: "⌘2",
            run: () => set("view", "falling"),
            keywords: "midi waterfall top bottom",
          },
          {
            label: "Sheet music",
            icon: FileMusicIcon,
            shortcut: "⌘3",
            run: () => set("view", "sheet"),
            keywords: "score notation",
          },
          {
            label: chat ? "Hide chat" : "Show chat",
            icon: ChatIcon,
            shortcut: "⌘P",
            run: () => set("chat", !chat),
          },
          {
            label: "New chat",
            icon: BubbleChatAddIcon,
            shortcut: "⇧⌘N",
            run: () => window.dispatchEvent(new Event("newchat")),
            keywords: "start over",
          },
          {
            label: "Clear Claude’s marks",
            icon: ViewOffIcon,
            run: () => window.dispatchEvent(new Event("clearmarks")),
            keywords: "remove annotations overlays hide",
          },
        ]
      : []),
    ...recordings.flatMap((r) => [
      {
        label: r.title,
        icon: HeadphonesIcon,
        detail: r.artist ?? clock(r.duration),
        run: () => go(r.id),
      },
      ...r.sections.map((s) => ({
        label: s.name,
        icon: MusicNote03Icon,
        detail: r.title,
        run: () => openSection(r.id, s.id),
      })),
    ]),
    {
      label: dark ? "Use light appearance" : "Use dark appearance",
      icon: dark ? Sun03Icon : Moon02Icon,
      run: () => set("theme", dark ? "light" : "dark"),
      keywords: "theme",
    },
    {
      label: "Keyboard shortcuts",
      icon: CommandIcon,
      shortcut: "?",
      run: () => showShortcuts(true),
      keywords: "help keys commands hotkeys",
    },
    {
      label: "Settings",
      icon: Settings01Icon,
      shortcut: "⌘,",
      run: () => window.shed.openSettings(),
    },
  ]

  const selection = (
    <motion.span layoutId="selection" aria-hidden className="selection" />
  )
  const nav = (
    to: string,
    icon: typeof Add01Icon,
    label: string,
    extra?: React.ReactNode
  ) => (
    <button
      className={page === to ? "current" : ""}
      aria-current={page === to ? "page" : undefined}
      onClick={() => go(to)}
    >
      {page === to && selection}
      <Icon icon={icon} size={19} />
      {label}
      {extra}
    </button>
  )
  const recent = recordings
    .toSorted((a, b) => b.created - a.created)
    .slice(0, 30)
  const today = streak.log.days[streak.today]

  if (!loaded) return <main />
  return (
    <>
      <main
        className={(sidebar ? "" : "closed") + (dropping ? " dragging" : "")}
      >
        <header>
          <button
            aria-label="Toggle sidebar"
            title="Toggle sidebar (⌘S)"
            aria-expanded={sidebar}
            onClick={() => toggleSidebar()}
          >
            <Icon icon={LayoutLeftIcon} size={18} />
          </button>
          <nav>
            <button
              aria-label="Back"
              title="Back (⌘[)"
              disabled={!index}
              onClick={() => travel(-1)}
            >
              <Icon icon={ArrowLeft01Icon} size={19} strokeWidth={2} />
            </button>
            <button
              aria-label="Forward"
              title="Forward (⌘])"
              disabled={index === depth - 1}
              onClick={() => travel(1)}
            >
              <Icon icon={ArrowRight01Icon} size={19} strokeWidth={2} />
            </button>
          </nav>
          {recording && (
            <div className="window-title" key={recording.id}>
              <button title="Show in Library" onClick={() => go("library")}>
                Library /
              </button>
              <Rename
                value={recording.title}
                label="Recording name"
                done={(title) =>
                  title && patch(recording.id, (r) => ({ ...r, title }))
                }
              />
              <button
                className="video-options"
                aria-label="Recording actions"
                onClick={() => void recordingMenu(recording)}
              >
                <Icon icon={MoreHorizontalIcon} size={17} />
              </button>
            </div>
          )}
          <div id="window-tools" />
          <button
            className="toggle-preview"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            onClick={() => showShortcuts(true)}
          >
            <Icon icon={CommandIcon} size={17} />
          </button>
          {recording && (
            <button
              className="toggle-preview"
              aria-label={chat ? "Hide chat" : "Show chat"}
              aria-expanded={chat}
              title={(chat ? "Hide" : "Show") + " chat (⌘P)"}
              onClick={() => set("chat", !chat)}
            >
              <Icon icon={LayoutRightIcon} size={18} />
            </button>
          )}
          {page === "library" && (
            <button className="window-action" onClick={() => go("new")}>
              <Icon icon={Add01Icon} strokeWidth={2.3} size={16} />
              New study
            </button>
          )}
        </header>
        <aside inert={!sidebar} aria-hidden={!sidebar}>
          {nav("new", Add01Icon, "New study", <kbd>⌘N</kbd>)}
          {nav("library", LibraryBigIcon, "Library")}
          {nav(
            "practice",
            Calendar03Icon,
            "Practice",
            streak.current > 0 && (
              <span
                className="streak-chip"
                data-today={streak.done || undefined}
                title={
                  streak.done
                    ? "Today counts"
                    : "Practise for five minutes to keep your streak"
                }
              >
                <Icon icon={Fire02Icon} size={14} />
                {streak.current}
              </span>
            )
          )}
          <div className="sidebar-list scroll-fade">
            {imports.length > 0 && page !== "new" && (
              <>
                <h3>Importing</h3>
                {imports.map((i) => (
                  <button
                    key={i.id}
                    title={i.error ?? i.name}
                    onClick={() => (i.error ? dismissImport(i.id) : go("new"))}
                  >
                    {i.error ? (
                      <Icon icon={AlertCircleIcon} size={16} />
                    ) : (
                      <i className="spinner" />
                    )}
                    <span>{i.error ?? i.name}</span>
                  </button>
                ))}
              </>
            )}
            {recent.length > 0 && (
              <div className="list-head">
                <h3>Recordings</h3>
                <button
                  className="list-refresh"
                  title="Refresh recordings"
                  aria-label="Refresh recordings"
                  data-spinning={refreshing || undefined}
                  disabled={refreshing}
                  onClick={() => {
                    setRefreshing(true)
                    void reload().finally(() => setRefreshing(false))
                  }}
                >
                  <Icon icon={RefreshIcon} size={14} />
                </button>
              </div>
            )}
            {recent.map((r) => (
              <div className="study" key={r.id}>
                <div
                  className="nav-video"
                  onContextMenu={(e) => {
                    e.preventDefault()
                    void recordingMenu(r)
                  }}
                >
                  {renaming === r.id ? (
                    <div className="editing-row">
                      <Rename
                        autoFocus
                        value={r.title}
                        label="Recording name"
                        done={(title) => {
                          setRenaming(undefined)
                          if (title) patch(r.id, (x) => ({ ...x, title }))
                        }}
                      />
                    </div>
                  ) : (
                    <button
                      className={
                        "video-row" +
                        (page === r.id && !open[r.id] ? " current" : "")
                      }
                      aria-current={page === r.id ? "page" : undefined}
                      title={r.title}
                      onClick={() => {
                        if (page === r.id && open[r.id]) {
                          openSection(r.id)
                          player.setLoop(null)
                        } else go(r.id)
                      }}
                    >
                      {page === r.id && !open[r.id] && selection}
                      <span className="video-info">
                        <span className="video-title">{r.title}</span>
                        <span className="video-detail">
                          <span>{r.artist ?? clock(r.duration)}</span>
                          <time>{ago(r.opened)}</time>
                        </span>
                      </span>
                    </button>
                  )}
                  <div className="row-options">
                    <button
                      aria-label={"Actions for " + r.title}
                      onClick={() => void recordingMenu(r)}
                    >
                      <Icon icon={MoreHorizontalIcon} size={15} />
                    </button>
                  </div>
                </div>
                {page === r.id &&
                  r.sections.map((s) => (
                    <div
                      className="passage-row"
                      key={s.id}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        void sectionMenu(r, s)
                      }}
                    >
                      {renaming === s.id ? (
                        <div className="editing-row">
                          <Rename
                            autoFocus
                            value={s.name}
                            label="Passage name"
                            done={(name) => {
                              setRenaming(undefined)
                              if (name)
                                patchSection(r.id, s.id, (x) => ({
                                  ...x,
                                  name,
                                }))
                            }}
                          />
                        </div>
                      ) : (
                        <button
                          className={open[r.id] === s.id ? "current" : ""}
                          aria-current={open[r.id] === s.id || undefined}
                          onClick={() => openSection(r.id, s.id)}
                          onDoubleClick={() => setRenaming(s.id)}
                        >
                          {open[r.id] === s.id && selection}
                          {(jobs[s.id] && !jobs[s.id].error) || asks[s.id] ? (
                            <i className="spinner" />
                          ) : (
                            <Icon icon={MusicNote03Icon} size={15} />
                          )}
                          <span>{s.name}</span>
                          {s.bestRate && (
                            <small title="Fastest loop you’ve played">
                              {Math.round(s.bestRate * 100)}%
                            </small>
                          )}
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            ))}
          </div>
          {update && (
            <button
              className="update"
              title={`Restart to finish updating to ${update}. It also installs when you quit.`}
              onClick={() => void window.shed.restart()}
            >
              <Icon icon={RefreshIcon} size={16} />
              <span>Restart to update</span>
            </button>
          )}
          <div className="foot">
            <button
              title="Settings (⌘,)"
              aria-label="Settings"
              onClick={() => window.shed.openSettings()}
            >
              <Icon icon={Settings01Icon} size={17} />
            </button>
            <button
              className="foot-time"
              title="Practice today"
              onClick={() => go("practice")}
              style={
                {
                  "--share": Math.min(1, (today?.practice ?? 0) / 60 / goal),
                } as React.CSSProperties
              }
            >
              <i aria-hidden />
              {duration(today?.practice ?? 0)} today
            </button>
            <button
              className="bottom"
              title="Command palette (⌘K)"
              aria-label="Command palette"
              onClick={() => showPalette(true)}
            >
              <Icon icon={Search01Icon} size={17} />
            </button>
          </div>
        </aside>
        <section className="surface">
          {removal && (
            <div
              className="remove-confirmation"
              role="alert"
              onKeyDown={(e) => {
                if (e.key === "Escape") setRemoval(undefined)
              }}
            >
              <div>
                <strong>
                  {removal.section
                    ? `Delete “${removal.section.name}”?`
                    : `Move “${removal.recording.title}” to Trash?`}
                </strong>
                <small>
                  {removal.section
                    ? "Its transcription and chat go with it. The recording stays."
                    : "Includes its audio, passages and chats."}
                </small>
              </div>
              <button autoFocus onClick={() => setRemoval(undefined)}>
                Cancel
              </button>
              <button
                className="danger"
                onClick={() => {
                  const { recording: r, section: s } = removal
                  setRemoval(undefined)
                  if (s) removeSection(r.id, s.id)
                  else void trash(r.id)
                }}
              >
                {removal.section ? "Delete" : "Move to Trash"}
              </button>
            </div>
          )}
          {error && !removal && (
            <div className="notice" role="alert">
              <Icon icon={AlertCircleIcon} size={16} />
              <span>{error}</span>
              <button onClick={() => say("")}>Dismiss</button>
            </div>
          )}
          {recording ? (
            <Study key={recording.id} recording={recording} />
          ) : page === "library" ? (
            <Library onMenu={(r) => void recordingMenu(r)} />
          ) : page === "practice" ? (
            <Practice />
          ) : (
            <Home band={band} setBand={setBand} />
          )}
        </section>
      </main>
      {dropping && (
        <div className="drop-veil" aria-hidden>
          <span>
            <Icon icon={HeadphonesIcon} size={22} /> Drop to open in Shed
          </span>
        </div>
      )}
      {shortcuts && (
        <Shortcuts
          close={() => showShortcuts(false)}
          search={() => {
            showShortcuts(false)
            showPalette(true)
          }}
        />
      )}
      {palette && (
        <CommandMenu items={commands} close={() => showPalette(false)} />
      )}
    </>
  )
}
