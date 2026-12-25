import { useState } from "react"
import {
  HeadphonesIcon,
  MoreHorizontalIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons"
import { Icon } from "./Icon"
import { ago, clock } from "./lib/time"
import type { Recording } from "./lib/types"
import { go, openSection, useStore } from "./store"

export function Library({ onMenu }: { onMenu: (r: Recording) => void }) {
  const [query, setQuery] = useState("")
  const recordings = useStore((s) => s.recordings)
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = recordings
    .filter((r) => {
      const text = [r.title, r.artist, ...r.sections.map((s) => s.name)]
        .join(" ")
        .toLowerCase()
      return words.every((w) => text.includes(w))
    })
    .toSorted((a, b) => b.opened - a.opened)
  return (
    <div className="library">
      <div className="pinned">
        <h1>Library</h1>
        <div className="search-field">
          <label>
            <Icon icon={Search01Icon} size={17} />
            <input
              type="search"
              aria-label="Search recordings"
              placeholder="Search recordings, players and passages"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
      </div>
      <div className="page-results scroll-fade">
        {found.map((r) => (
          <div
            className="item"
            key={r.id}
            onContextMenu={(e) => {
              e.preventDefault()
              onMenu(r)
            }}
          >
            <button onClick={() => go(r.id)}>
              <span className="thumb">
                {r.cover ? (
                  <img alt="" src={"shed://library/" + r.id + "/" + r.cover} />
                ) : (
                  <Icon icon={HeadphonesIcon} size={18} />
                )}
              </span>
              <span className="item-text">
                <b>{r.title}</b>
                <small>
                  {[r.artist, clock(r.duration)].filter(Boolean).join(" · ")}
                </small>
              </span>
            </button>
            <span className="passages">
              {r.sections.slice(0, 3).map((s) => (
                <button
                  key={s.id}
                  className="passage"
                  onClick={() => openSection(r.id, s.id)}
                >
                  {s.name}
                </button>
              ))}
              {r.sections.length > 3 && <small>+{r.sections.length - 3}</small>}
            </span>
            <small className="when">{ago(r.opened)}</small>
            <button
              className="icon-button"
              aria-label={"Actions for " + r.title}
              onClick={() => onMenu(r)}
            >
              <Icon icon={MoreHorizontalIcon} size={16} />
            </button>
          </div>
        ))}
        {!found.length && (
          <div className="blank">
            <Icon icon={HeadphonesIcon} size={26} />
            <h2>
              {query
                ? "Nothing matches “" + query + "”"
                : "Nothing in the shed yet"}
            </h2>
            {!query && (
              <button className="solid" onClick={() => go("new")}>
                Add a recording
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
