import { useEffect } from "react"
import { UnfoldMoreIcon } from "@hugeicons/core-free-icons"
import { Icon } from "./Icon"
import type { ModelId } from "./lib/types"
import { usePianoName } from "./piano"
import { set, useSettings } from "./settings"
import type { MenuItem } from "./shed"
import { connectClaude, setup, useStore } from "./store"
import { MODELS } from "./models"

function Pick({
  label,
  detail,
  value,
  items,
  choose,
  disabled,
}: {
  label: string
  detail?: string
  value: string
  items: MenuItem[]
  choose: (id: string) => void
  disabled?: boolean
}) {
  return (
    <div className="setting">
      <span>
        {label}
        {detail && <small>{detail}</small>}
      </span>
      <button
        aria-label={label + ": " + value}
        disabled={disabled}
        onClick={async () => {
          const id = await window.shed.menu(items)
          if (id !== null) choose(id)
        }}
      >
        {value}
        <i>
          <Icon icon={UnfoldMoreIcon} size={12} strokeWidth={2.2} />
        </i>
      </button>
    </div>
  )
}

const themes = { system: "System", light: "Light", dark: "Dark" }
const title = (s: string) =>
  s === "xhigh" ? "Extra High" : s[0].toUpperCase() + s.slice(1)

const shortcuts = [
  ["Show or hide the sidebar", "⌘S"],
  ["Show or hide the chat", "⌘P"],
  ["New chat", "⇧⌘N"],
  ["Show or hide marks", "O"],
  ["Play or pause", "Space"],
  ["Play again from the start marker", "↩"],
  ["Put the start marker at the playhead", "P"],
  ["Back or forward 2 seconds, ½ with ⇧", "← →"],
  ["Scrub or select", "R"],
  ["Start or end the passage at the playhead", "[ ]"],
  ["Transcribe the passage", "⌘↩"],
  ["Loop", "L"],
  ["Click", "M"],
  ["Change the sound", "S"],
  ["Slower, faster, full speed", "− = 0"],
  ["Across, falling, sheet", "⌘1 ⌘2 ⌘3"],
  ["Command palette", "⌘K"],
]

export function SettingsWindow() {
  const s = useSettings()
  const engine = useStore((x) => x.engine)
  const claude = useStore((x) => x.claude)
  const models = useStore((x) => x.models)
  const device = usePianoName()
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" || (e.metaKey && e.key === "w")) window.close()
    }
    const focus = () => void connectClaude().catch(() => {})
    window.addEventListener("keydown", escape)
    window.addEventListener("focus", focus)
    return () => {
      window.removeEventListener("keydown", escape)
      window.removeEventListener("focus", focus)
    }
  }, [])
  const model = models.find((m) => m.value === s.claude) ?? models[0]
  return (
    <main className="settings">
      <header>
        <h1>Settings</h1>
      </header>
      <div className="settings-body">
        <section>
          <Pick
            label="Appearance"
            value={themes[s.theme]}
            items={(Object.keys(themes) as (keyof typeof themes)[]).map(
              (id) => ({
                label: themes[id],
                id,
                checked: s.theme === id,
              })
            )}
            choose={(id) => set("theme", id as typeof s.theme)}
          />
          <Pick
            label="Daily practice goal"
            value={s.goal + " min"}
            items={[10, 15, 20, 30, 45, 60, 90, 120].map((n) => ({
              label: n + " minutes",
              id: String(n),
              checked: s.goal === n,
            }))}
            choose={(id) => set("goal", Number(id))}
          />
          <Pick
            label="When you pause"
            detail="⇧Space does the other one"
            value={s.rewind ? "Return to start marker" : "Stay in place"}
            items={[
              { label: "Stay in Place", id: "stay", checked: !s.rewind },
              {
                label: "Return to Start Marker",
                id: "rewind",
                checked: s.rewind,
              },
            ]}
            choose={(id) => set("rewind", id === "rewind")}
          />
          <div className="setting">
            <span>
              Piano keyboard
              <small>
                Connect one over USB or Bluetooth and its keys light up here
              </small>
            </span>
            <em>{device || "Not connected"}</em>
          </div>
        </section>
        <h2>Transcription</h2>
        <section>
          <Pick
            label="Default model"
            detail={MODELS[s.model].detail}
            value={MODELS[s.model].name}
            items={(Object.keys(MODELS) as ModelId[]).map((id) => ({
              label: MODELS[id].name,
              sublabel: MODELS[id].detail,
              id,
              checked: s.model === id,
            }))}
            choose={(id) => set("model", id as ModelId)}
          />
          <div className="setting">
            <span>
              Models on this Mac
              <small>
                {engine.error ??
                  (engine.installing
                    ? engine.label
                    : engine.ready
                      ? "Everything runs locally"
                      : "About 1 GB, once")}
              </small>
            </span>
            {engine.installing ? (
              <progress value={engine.value || undefined} />
            ) : engine.ready ? (
              <em>Installed</em>
            ) : (
              <button className="plain" onClick={() => void setup()}>
                Set up
              </button>
            )}
          </div>
        </section>
        <h2>Claude</h2>
        <section>
          <div className="setting">
            <span>
              Claude Code
              <small>
                {!claude
                  ? "Checking"
                  : !claude.installed
                    ? "Install Claude Code, then reopen this window"
                    : claude.signedIn
                      ? "Uses your subscription through the Claude Code on this Mac"
                      : "Run “claude” in Terminal and sign in"}
              </small>
            </span>
            <em>
              {claude?.signedIn
                ? claude.plan
                  ? "Connected · " + title(claude.plan)
                  : "Connected"
                : claude
                  ? "Not connected"
                  : ""}
            </em>
          </div>
          <Pick
            label="Model"
            detail={model?.detail}
            value={model?.name ?? "Default"}
            disabled={!models.length}
            items={models.map((m) => ({
              label: m.name,
              sublabel: m.detail,
              id: m.value,
              checked: m.value === model?.value,
            }))}
            choose={(id) => {
              set("claude", id)
              if (
                !models.find((m) => m.value === id)?.efforts.includes(s.effort)
              )
                set("effort", "")
            }}
          />
          <Pick
            label="Effort"
            detail="Higher thinks longer and uses more of your limit"
            value={s.effort ? title(s.effort) : "Automatic"}
            disabled={!model?.efforts.length}
            items={[
              { label: "Automatic", id: "auto", checked: !s.effort },
              ...(model?.efforts ?? []).map((e) => ({
                label: title(e),
                id: e,
                checked: s.effort === e,
              })),
            ]}
            choose={(id) => set("effort", id === "auto" ? "" : id)}
          />
        </section>
        <h2>Keyboard shortcuts</h2>
        <section>
          {shortcuts.map(([label, keys]) => (
            <div className="setting" key={label}>
              <span>{label}</span>
              <kbd>{keys}</kbd>
            </div>
          ))}
        </section>
      </div>
    </main>
  )
}
