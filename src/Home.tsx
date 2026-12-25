import { useState } from "react"
import { motion } from "motion/react"
import {
  AlertCircleIcon,
  ArrowRight01Icon,
  ArrowUp02Icon,
  Attachment01Icon,
  Cancel01Icon,
  FileAudioIcon,
  HeadphonesIcon,
  Link01Icon,
} from "@hugeicons/core-free-icons"
import { Icon } from "./Icon"
import { ago } from "./lib/time"
import { Setup } from "./Setup"
import { add, dismissImport, go, openSection, useStore } from "./store"

export function Home({
  band,
  setBand,
}: {
  band: boolean
  setBand: (b: boolean) => void
}) {
  const [text, setText] = useState("")
  const imports = useStore((s) => s.imports)
  const recordings = useStore((s) => s.recordings)
  const ready = useStore((s) => s.engine.ready)
  const last = recordings.reduce(
    (a, b) => (!a || b.opened > a.opened ? b : a),
    undefined as (typeof recordings)[number] | undefined
  )
  const recent = last?.sections.toSorted((a, b) => b.created - a.created)[0]
  const submit = () => {
    if (!text.trim()) return
    void add(text, band)
    setText("")
  }
  const choose = async () => {
    const path = await window.shed.choose()
    if (path) void add(path, band)
  }
  return (
    <div className="start">
      <motion.div className="homebox" initial={false}>
        <div className="mark" aria-hidden>
          <svg width="0" height="0">
            <filter
              id="recess"
              colorInterpolationFilters="sRGB"
              x="-25%"
              y="-25%"
              width="150%"
              height="150%"
            >
              <feGaussianBlur
                in="SourceAlpha"
                stdDeviation="2.1"
                result="feather"
              />
              <feOffset in="feather" dy="2.6" result="offsetBlur" />
              <feComposite
                in="SourceAlpha"
                in2="offsetBlur"
                operator="out"
                result="edge"
              />
              <feFlood floodColor="light-dark(#00000014, #00000061)" />
              <feComposite in2="edge" operator="in" />
              <feComposite in2="SourceGraphic" operator="over" />
            </filter>
          </svg>
          <span />
        </div>
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <textarea
            autoFocus
            className="entry"
            rows={1}
            aria-label="Link or file"
            placeholder="Paste a YouTube link, or drop a recording here"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={(e) => {
              // A lone link needs no second step.
              const link = e.clipboardData.getData("text").trim()
              if (text || !/^https?:\/\/\S+$/.test(link)) return
              e.preventDefault()
              void add(link, band)
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="tools">
            <button
              type="button"
              aria-label="Choose a file"
              title="Choose a file (⌘O)"
              onClick={() => void choose()}
            >
              <Icon icon={Attachment01Icon} size={18} />
            </button>
            <div
              className="segments"
              role="radiogroup"
              aria-label="What’s playing"
            >
              {[false, true].map((b) => (
                <button
                  type="button"
                  key={String(b)}
                  role="radio"
                  aria-checked={band === b}
                  title={
                    b
                      ? "Dettato can separate the piano from the bass and drums"
                      : "Every note belongs to the piano"
                  }
                  onClick={() => setBand(b)}
                >
                  {b ? "With a band" : "Solo piano"}
                </button>
              ))}
            </div>
            <button
              className="send bottom"
              aria-label="Open"
              disabled={!text.trim()}
            >
              <Icon icon={ArrowUp02Icon} size={18} strokeWidth={2.2} />
            </button>
          </div>
        </form>
        <div className="below">
          {!ready && <Setup />}
          {imports.map((i) => (
            <div
              className="import"
              key={i.id}
              role={i.error ? "alert" : "status"}
            >
              <Icon
                icon={
                  i.error
                    ? AlertCircleIcon
                    : /^\S+\.\S+\//.test(i.name)
                      ? Link01Icon
                      : FileAudioIcon
                }
                size={18}
              />
              <div>
                <b>{i.name}</b>
                <small>{i.error ?? i.label}</small>
                {!i.error && <progress value={i.value || undefined} />}
              </div>
              <button
                className="icon-button"
                aria-label={i.error ? "Dismiss" : "Cancel import"}
                onClick={() => dismissImport(i.id)}
              >
                <Icon icon={Cancel01Icon} size={15} />
              </button>
            </div>
          ))}
          {!imports.length && (
            <div className={"bins" + (last ? "" : " single")}>
              <div className="bin">
                <div className="bin-head">
                  <button className="bin-add" onClick={() => void choose()}>
                    <Icon icon={FileAudioIcon} size={26} />
                    <span>
                      <b>Open a recording</b>
                      <small>Audio or video from your Mac</small>
                    </span>
                    <Icon icon={ArrowRight01Icon} size={16} />
                  </button>
                </div>
              </div>
              {last && (
                <div className="bin">
                  <div className="bin-head">
                    <button
                      className="bin-add"
                      onClick={() =>
                        recent ? openSection(last.id, recent.id) : go(last.id)
                      }
                    >
                      {last.cover ? (
                        <img
                          className="cover"
                          alt=""
                          src={"shed://library/" + last.id + "/" + last.cover}
                        />
                      ) : (
                        <Icon icon={HeadphonesIcon} size={26} />
                      )}
                      <span>
                        <b>Pick up where you left off</b>
                        <small>
                          {last.title}
                          {" · " + ago(last.opened)}
                        </small>
                      </span>
                      <Icon icon={ArrowRight01Icon} size={16} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  )
}
