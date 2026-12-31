import { useEffectEvent, useLayoutEffect, useRef } from "react"
import { Cancel01Icon, CommandIcon } from "@hugeicons/core-free-icons"
import { Icon } from "./Icon"
import { useGlass } from "./useGlass"
import "./commands.css"

const groups: [string, [string, string[]][]][] = [
  [
    "Playback",
    [
      ["Play or pause", ["Space"]],
      ["Pause and return to the start marker", ["⇧Space"]],
      ["Play again from the start marker", ["↩"]],
      ["Put the start marker at the playhead", ["P"]],
      ["Move 2 seconds, or ½ with ⇧", ["←", "→"]],
      ["Slower, faster, full speed", ["−", "=", "0"]],
      ["Loop", ["L"]],
      ["Click", ["M"]],
      ["Walking bass", ["B"]],
      ["Change the sound", ["S"]],
    ],
  ],
  [
    "Passage",
    [
      ["Scrub or select", ["R"]],
      ["Start or end at the playhead", ["[", "]"]],
      ["Transcribe", ["⌘↩"]],
      ["Clear the selection", ["Esc"]],
    ],
  ],
  [
    "Music",
    [
      ["Across, falling, sheet", ["⌘1", "⌘2", "⌘3"]],
      ["Show or hide Claude’s marks", ["O"]],
      ["Show or hide the piano", ["K"]],
    ],
  ],
  [
    "Selected notes",
    [
      ["Select every note", ["⌘A"]],
      ["Move by a semitone", ["↑", "↓"]],
      ["Switch hands", ["H"]],
      ["Delete", ["⌫"]],
      ["Undo", ["⌘Z"]],
    ],
  ],
  [
    "App",
    [
      ["Show or hide the sidebar", ["⌘S"]],
      ["Show or hide the chat", ["⌘P"]],
      ["New chat", ["⇧⌘N"]],
      ["New study", ["⌘N"]],
      ["Open a recording", ["⌘O"]],
      ["Library", ["⇧⌘K"]],
      ["Back, forward", ["⌘[", "⌘]"]],
      ["Settings", ["⌘,"]],
    ],
  ],
]

/** Every shortcut on one card. Press ? anywhere to see it. */
export function Shortcuts({
  close,
  search,
}: {
  close: () => void
  search: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const finish = useEffectEvent(() => {
    dialog.current?.close()
    close()
  })
  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== "?") return
      e.preventDefault()
      e.stopImmediatePropagation()
      finish()
    }
    const blur = () => finish()
    window.addEventListener("keydown", key, true)
    window.addEventListener("blur", blur)
    return () => {
      window.removeEventListener("keydown", key, true)
      window.removeEventListener("blur", blur)
      element.close()
    }
  }, [])
  useGlass(dialog)
  return (
    <dialog
      ref={dialog}
      aria-labelledby="shortcuts-title"
      className="command-menu shortcuts"
      onKeyDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="shortcuts-title">
        <h2 id="shortcuts-title">Keyboard shortcuts</h2>
        <button className="icon-button" aria-label="Close" onClick={close}>
          <Icon icon={Cancel01Icon} size={15} />
        </button>
      </div>
      <div className="shortcuts-body">
        <div>
          {groups.map(([name, rows]) => (
            <section key={name}>
              <h3>{name}</h3>
              <dl>
                {rows.map(([label, keys]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      {keys.map((k) => (
                        <kbd key={k}>{k}</kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
      <div className="command-hints">
        <button onClick={search}>
          <Icon icon={CommandIcon} size={14} /> Search all commands{" "}
          <kbd>⌘K</kbd>
        </button>
        <span className="spacer" />
        <kbd>?</kbd> Open this anytime
      </div>
    </dialog>
  )
}
