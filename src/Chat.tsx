import { memo, useLayoutEffect, useRef, useState } from "react"
import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"
import {
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowTurnBackwardIcon,
  ArrowUp02Icon,
  BubbleChatAddIcon,
  Cancel01Icon,
  Dumbbell01Icon,
  FlowConnectionIcon,
  GridViewIcon,
  Idea01Icon,
  MetronomeIcon,
  MusicNote03Icon,
  Route01Icon,
  SparklesIcon,
  StopIcon,
} from "@hugeicons/core-free-icons"
import { ExerciseCard } from "./ExerciseCard"
import { Icon } from "./Icon"
import { PRESETS } from "./lib/presets"
import { ago } from "./lib/time"
import type {
  Conversation,
  Message,
  Overlay,
  Section,
  TakeId,
} from "./lib/types"
import { takeName } from "./models"
import { set, useSettings } from "./settings"
import type { MenuItem } from "./shed"
import { useStore } from "./store"

const icons = {
  overview: SparklesIcon,
  voicings: GridViewIcon,
  line: Route01Icon,
  leading: FlowConnectionIcon,
  rhythm: MetronomeIcon,
  practice: Dumbbell01Icon,
} as Record<string, typeof SparklesIcon>

/** What a link in a reply lights up on the music. */
export type Pointing = {
  overlay?: string
  notes?: string[]
  range?: [number, number]
  /** The reply the link is in. */
  message?: string
}
export function parseLink(href: string | undefined): Pointing | undefined {
  if (!href?.startsWith("#")) return
  const target = decodeURIComponent(href.slice(1))
  if (/^a\d+$/.test(target)) return { overlay: target }
  // One time is a single moment on the music.
  const range = /^t=(\d+(?:\.\d+)?)(?:[-–](\d+(?:\.\d+)?))?$/.exec(target)
  if (range) {
    const [a, b] = [Number(range[1]), Number(range[2] ?? range[1])]
    return { range: [Math.min(a, b), Math.max(a, b)] }
  }
  if (/^[ndr]\d+(, ?[ndr]\d+)*$/.test(target))
    return { notes: target.split(/, ?/) }
}

const effortName = (e: string) =>
  e === "xhigh" ? "Extra High" : e[0].toUpperCase() + e.slice(1)

export function ModelButton() {
  const { claude, effort } = useSettings()
  const models = useStore((s) => s.models)
  const limits = useStore((s) => s.limits)
  const model = models.find((m) => m.value === claude) ?? models[0]
  return (
    <button
      className="model-button"
      title="Claude model and effort"
      disabled={!models.length}
      onClick={async () => {
        const items: MenuItem[] = [
          { label: "Model", header: true },
          ...models.map((m) => ({
            label: m.name,
            sublabel: m.detail,
            id: "model:" + m.value,
            checked: m.value === model?.value,
          })),
        ]
        if (model?.efforts.length)
          items.push(
            { label: "-" },
            { label: "Effort", header: true },
            { label: "Automatic", id: "effort:", checked: !effort },
            ...model.efforts.map((e) => ({
              label: effortName(e),
              id: "effort:" + e,
              checked: effort === e,
            }))
          )
        if (limits?.session != null)
          items.push(
            { label: "-" },
            {
              label: `Session limit ${Math.round(limits.session * 100)}% used`,
              header: true,
            }
          )
        const choice = await window.shed.menu(items)
        if (!choice) return
        const [kind, value] = [
          choice.split(":")[0],
          choice.slice(choice.indexOf(":") + 1),
        ]
        if (kind === "effort") return set("effort", value)
        set("claude", value)
        const next = models.find((m) => m.value === value)
        if (effort && !next?.efforts.includes(effort)) set("effort", "")
      }}
    >
      <span>
        {(model?.value === "default"
          ? model.detail.split(" · ")[0]
          : model?.name) ?? "Claude"}
      </span>
      {effort && <small>{effortName(effort)}</small>}
      <Icon icon={ArrowDown01Icon} size={13} strokeWidth={2} />
    </button>
  )
}

const Reply = memo(function Reply({
  message,
  running,
  latest,
  active,
  focus,
  section,
  point,
  onShow,
  onFocus,
  onTake,
  onAsk,
}: {
  message: Message
  running: boolean
  latest: boolean
  /** Its marks are the ones on the music now. */
  active: boolean
  focus?: string
  section?: Section
  point: (target?: Pointing, open?: boolean) => void
  onShow: (id: string) => void
  onFocus: (message: string, overlay?: string) => void
  onTake: (id: TakeId) => void
  onAsk: (text: string) => void
}) {
  const { overlays = [], exercises = [], steps = [] } = message
  const step = steps.findLast((s) => !s.done)
  const link = (
    target: Pointing | undefined,
    children: React.ReactNode,
    href?: string
  ) => {
    if (!target)
      return (
        <button
          className="chat-url"
          onClick={() => href && void window.shed.openLink(href)}
        >
          {children}
        </button>
      )
    const overlay = overlays.find((o) => o.id === target.overlay)
    return (
      <button
        className="music-link"
        data-tint={overlay?.tint}
        onPointerEnter={() => active && point(target)}
        onPointerLeave={() => point()}
        onClick={() => {
          onShow(message.id)
          if (overlay) onFocus(message.id, overlay.id)
          else point({ ...target, message: message.id }, true)
        }}
      >
        {children}
      </button>
    )
  }
  return (
    <div className="reply" data-active={active || undefined}>
      {message.text && (
        <Markdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ href, children }) => link(parseLink(href), children, href),
            img: () => null,
          }}
        >
          {message.text}
        </Markdown>
      )}
      {message.versions?.map((id) => {
        const take = section?.takes[id]
        if (!section || !take?.rewrite) return null
        const showing = section.model === id
        return (
          <div className="version" key={id}>
            <span>
              <b>{takeName(section, id)}</b>
              <small>
                {take.rewrite.detail ?? take.notes.length + " notes"}
              </small>
            </span>
            <button onClick={() => onTake(showing ? take.rewrite!.from : id)}>
              {showing ? "Show original" : "Show version"}
            </button>
          </div>
        )
      })}
      {overlays.length > 0 && (
        <ul className="marks" aria-label="Marks on the music">
          {overlays.map((o: Overlay) => (
            <li key={o.id}>
              <button
                data-tint={o.tint}
                aria-pressed={active && focus === o.id}
                onPointerEnter={() =>
                  active && !focus && point({ overlay: o.id })
                }
                onPointerLeave={() => point()}
                onClick={() => {
                  onShow(message.id)
                  onFocus(
                    message.id,
                    active && focus === o.id ? undefined : o.id
                  )
                }}
              >
                <i />
                <span>
                  <b>{o.label}</b>
                  {o.detail && <small>{o.detail}</small>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {exercises.map((e) => (
        <ExerciseCard key={e.id} exercise={e} />
      ))}
      {running && (
        <div className="working" role="status">
          <i className="spinner" />
          {step?.label ?? (message.text ? "Writing" : "Listening closely")}
        </div>
      )}
      {message.stopped && <p className="faint">Stopped.</p>}
      {message.error && (
        <p className="problem">
          <Icon icon={AlertCircleIcon} size={15} /> {message.error}
        </p>
      )}
      {!running && !active && overlays.length > 0 && (
        <button className="quiet-button" onClick={() => onShow(message.id)}>
          Show these marks
        </button>
      )}
      {!running && latest && !!message.questions?.length && (
        <div className="follow-ups">
          {message.questions.map((q) => (
            <button key={q} onClick={() => onAsk(q)}>
              <Icon icon={ArrowTurnBackwardIcon} size={14} />
              <span>{q}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
})

const titleOf = (messages: Message[]) => messages[0]?.text ?? "New chat"

function ChatHeader({
  messages,
  chats,
  onNew,
  onOpen,
  onDelete,
}: {
  messages: Message[]
  chats: Conversation[]
  onNew: () => void
  onOpen: (id: string) => void
  onDelete: () => void
}) {
  const short = (s: string) => (s.length > 60 ? s.slice(0, 58) + "…" : s)
  return (
    <div className="chat-header">
      <button
        className="menu-button"
        title="Chats about this passage"
        onClick={async () => {
          const id = await window.shed.menu([
            { label: "Chats About This Passage", header: true },
            ...(messages.length
              ? [
                  {
                    label: short(titleOf(messages)),
                    id: "stay",
                    checked: true,
                  },
                ]
              : []),
            ...chats.map((c) => ({
              label: short(titleOf(c.messages)),
              sublabel: ago(c.messages.at(-1)!.time),
              id: "open:" + c.id,
            })),
            { label: "-" },
            {
              label: "Delete This Chat",
              id: "delete",
              enabled: !!messages.length,
            },
          ])
          if (id?.startsWith("open:")) onOpen(id.slice(5))
          if (id === "delete") onDelete()
        }}
      >
        <span>{titleOf(messages)}</span>
        <Icon icon={ArrowDown01Icon} size={12} strokeWidth={2} />
      </button>
      <span className="spacer" />
      {messages.length > 0 && (
        <button
          className="menu-button new-chat"
          title="Start a new chat and clear the marks (⇧⌘N)"
          onClick={onNew}
        >
          <Icon icon={BubbleChatAddIcon} size={15} />
          <span>New chat</span>
        </button>
      )}
    </div>
  )
}

export function Chat({
  messages,
  chats,
  onNew,
  onOpen,
  onDelete,
  running,
  ready,
  waiting,
  selected,
  shown,
  focus,
  section,
  point,
  onShow,
  onFocus,
  onTake,
  onClearSelection,
  onAsk,
  onStop,
}: {
  messages: Message[]
  chats: Conversation[]
  onNew: () => void
  onOpen: (id: string) => void
  onDelete: () => void
  running?: string
  /** A passage exists to ask about, even if it is not transcribed yet. */
  ready: boolean
  waiting: boolean
  selected: string[]
  shown?: string
  focus?: string
  section?: Section
  point: (target?: Pointing, open?: boolean) => void
  onShow: (id: string) => void
  onFocus: (message: string, overlay?: string) => void
  onTake: (id: TakeId) => void
  onClearSelection: () => void
  onAsk: (text: string, prompt?: string) => void
  onStop: () => void
}) {
  const [text, setText] = useState("")
  const list = useRef<HTMLDivElement>(null)
  const claude = useStore((s) => s.claude)
  const last = messages.at(-1)

  // Put the latest question at the top and leave the scroll alone after that.
  useLayoutEffect(() => {
    const element = list.current
    const question = element?.querySelector(".sent:nth-last-child(2)")
    if (!element || !question) return
    element.style.setProperty("--view", element.clientHeight + "px")
    element.scrollTop +=
      question.getBoundingClientRect().top -
      element.getBoundingClientRect().top -
      14
  }, [last?.id])

  const send = (question: string, prompt?: string) => {
    const clean = question.trim()
    if (!clean || running || !ready || waiting) return
    setText("")
    onAsk(clean, prompt)
  }
  const presets = (
    <div className="presets">
      {PRESETS.map((p) => (
        <button
          key={p.id}
          disabled={!ready || waiting || !!running}
          onClick={() => send(p.label, p.prompt)}
        >
          <Icon icon={icons[p.id]} size={18} />
          <span>
            <b>{p.label}</b>
            <small>{p.detail}</small>
          </span>
        </button>
      ))}
    </div>
  )
  const problem =
    claude && !claude.installed
      ? "Install Claude Code to ask about the music. Shed uses your own subscription."
      : claude && !claude.signedIn
        ? "Claude Code is signed out. Run “claude” in Terminal and sign in, then reopen Shed."
        : ""

  return (
    <section className="chat" aria-label="Claude">
      {(messages.length > 0 || chats.length > 0) && (
        <ChatHeader {...{ messages, chats, onNew, onOpen, onDelete }} />
      )}
      <div className="messages" ref={list}>
        {messages.length ? (
          <div className="message-list" role="log">
            {messages.map((m, i) =>
              m.role === "user" ? (
                <div className="sent" key={m.id}>
                  <div className="sent-bubble">
                    <p>{m.text}</p>
                  </div>
                  {!!m.about?.length && (
                    <small>
                      About {m.about.length} note
                      {m.about.length === 1 ? "" : "s"}
                    </small>
                  )}
                </div>
              ) : (
                <Reply
                  key={m.id}
                  message={m}
                  running={running === m.id}
                  latest={i === messages.length - 1}
                  active={shown === m.id}
                  focus={shown === m.id ? focus : undefined}
                  section={m.versions && section}
                  point={point}
                  onShow={onShow}
                  onFocus={onFocus}
                  onTake={onTake}
                  onAsk={(q) => send(q)}
                />
              )
            )}
          </div>
        ) : (
          <div className="chat-empty">
            <h2>Ask about this passage</h2>
            <p>
              {ready
                ? "Claude answers by drawing on the notes. Pick a starting point, or select notes and ask your own."
                : "Choose a passage on the waveform first. Then ask how it’s played and where it comes from."}
            </p>
            {presets}
          </div>
        )}
      </div>
      {problem && <div className="handoff">{problem}</div>}
      <form
        className="composer mini"
        onSubmit={(e) => {
          e.preventDefault()
          send(text)
        }}
      >
        {selected.length > 0 && (
          <span className="context-token">
            <Icon icon={MusicNote03Icon} size={13} />
            {selected.length} note{selected.length === 1 ? "" : "s"} selected
            <button
              type="button"
              aria-label="Clear selected notes"
              onClick={onClearSelection}
            >
              <Icon icon={Cancel01Icon} size={12} strokeWidth={2} />
            </button>
          </span>
        )}
        <textarea
          className="entry"
          rows={1}
          aria-label="Ask Claude"
          placeholder={
            selected.length
              ? "Ask about these notes…"
              : "Ask how it’s played or where it comes from…"
          }
          value={text}
          disabled={!ready}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault()
              send(text)
            }
            if (e.key === "Escape") e.currentTarget.blur()
          }}
        />
        <div className="tools">
          {messages.length > 0 && (
            <button
              type="button"
              title="Ideas to ask"
              aria-label="Ideas to ask"
              disabled={!!running}
              onClick={async () => {
                const id = await window.shed.menu(
                  PRESETS.map((p) => ({ label: p.label, id: p.id }))
                )
                const preset = PRESETS.find((p) => p.id === id)
                if (preset) send(preset.label, preset.prompt)
              }}
            >
              <Icon icon={Idea01Icon} size={17} />
            </button>
          )}
          <ModelButton />
          {running ? (
            <button
              type="button"
              className="send bottom"
              aria-label="Stop"
              onClick={onStop}
            >
              <Icon icon={StopIcon} size={15} />
            </button>
          ) : (
            <button
              className="send bottom"
              aria-label="Ask"
              disabled={!text.trim() || !ready || waiting}
            >
              <Icon icon={ArrowUp02Icon} size={18} strokeWidth={2.2} />
            </button>
          )}
        </div>
      </form>
    </section>
  )
}
