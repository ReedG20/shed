import { useState } from "react"
import {
  ArrowRight01Icon,
  Fire02Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import { Icon } from "./Icon"
import { counts, dayKey, duration, shiftDay, streak } from "./lib/practice"
import type { PracticeDay } from "./lib/types"
import { useSettings } from "./settings"
import { openSection, useStore } from "./store"

const WEEKS = 26
const date = (key: string) => new Date(key + "T12:00:00")
const long = (key: string) =>
  date(key).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  })

export function useStreak() {
  const log = useStore((s) => s.practice)
  const today = dayKey(new Date())
  const { current, best, today: done } = streak(log, today)
  return { log, today, current, best, done }
}

function sum(
  days: (PracticeDay | undefined)[],
  key: "active" | "practice" | "loops"
) {
  return days.reduce((n, d) => n + (d?.[key] ?? 0), 0)
}

export function Practice() {
  const { goal } = useSettings()
  const { log, today, current, best } = useStreak()
  const recordings = useStore((s) => s.recordings)
  const [hover, setHover] = useState<string>()
  const day = log.days[today]
  const active = day?.practice ?? 0
  const share = Math.min(1, active / 60 / goal)
  const week = Array.from({ length: 7 }, (_, i) => shiftDay(today, i - 6))
  const thisWeek = sum(
    week.map((d) => log.days[d]),
    "practice"
  )
  const lastWeek = sum(
    week.map((d) => log.days[shiftDay(d, -7)]),
    "practice"
  )

  // Columns are calendar weeks, ending with this one.
  const first = shiftDay(today, -date(today).getDay() - (WEEKS - 1) * 7)
  const cells = Array.from({ length: WEEKS * 7 }, (_, i) => shiftDay(first, i))
  const level = (key: string) => {
    const m = (log.days[key]?.practice ?? 0) / 60
    return !m ? 0 : m < goal * 0.34 ? 1 : m < goal * 0.67 ? 2 : m < goal ? 3 : 4
  }
  const drilled = new Map<string, { seconds: number; loops: number }>()
  for (const d of Object.values(log.days))
    for (const [id, s] of Object.entries(d.sections)) {
      const total = drilled.get(id) ?? { seconds: 0, loops: 0 }
      drilled.set(id, {
        seconds: total.seconds + s.seconds,
        loops: total.loops + s.loops,
      })
    }
  const passages = recordings
    .flatMap((r) => r.sections.map((s) => ({ r, s, total: drilled.get(s.id) })))
    .filter((p) => p.total && p.total.seconds >= 20)
    .sort((a, b) => b.total!.seconds - a.total!.seconds)
    .slice(0, 6)
  const most = passages[0]?.total?.seconds ?? 1
  const shownDay = hover ?? today
  const shown = log.days[shownDay]
  const left = Math.max(0, Math.ceil(goal - active / 60))
  const radius = 52
  const round = 2 * Math.PI * radius

  return (
    <div className="library practice">
      <div className="page-results scroll-fade">
        <h1>Practice</h1>
        <div className="today">
          <div
            className="goal-ring"
            role="img"
            aria-label={`${duration(active)} of ${goal} minutes today`}
          >
            <svg viewBox="0 0 120 120" aria-hidden>
              <circle cx="60" cy="60" r={radius} />
              <circle
                cx="60"
                cy="60"
                r={radius}
                className="fill"
                strokeDasharray={round}
                strokeDashoffset={round * (1 - share)}
                data-empty={!share || undefined}
              />
            </svg>
            <div>
              {share >= 1 ? (
                <Icon icon={Tick02Icon} size={22} strokeWidth={2.4} />
              ) : null}
              <b>{duration(active)}</b>
              <small>today</small>
            </div>
          </div>
          <div className="today-text">
            <div className="streak" data-lit={current > 0 || undefined}>
              <Icon icon={Fire02Icon} size={30} />
              <span>
                <b>{current}</b> day{current === 1 ? "" : "s"} in a row
              </span>
            </div>
            <p>
              {share >= 1
                ? "Goal met. Anything more today is gravy."
                : counts(day)
                  ? `Streak safe. ${left} more minute${left === 1 ? "" : "s"} to reach today’s goal.`
                  : current
                    ? "Five minutes in the shed today keeps it going."
                    : "Five minutes in the shed today starts a streak."}
            </p>
            <ol className="week">
              {week.map((d) => (
                <li
                  key={d}
                  data-done={counts(log.days[d]) || undefined}
                  data-today={d === today || undefined}
                >
                  <i>
                    {counts(log.days[d]) && (
                      <Icon icon={Tick02Icon} size={13} strokeWidth={2.6} />
                    )}
                  </i>
                  {date(d).toLocaleDateString(undefined, { weekday: "narrow" })}
                  <span className="sr-only">
                    {long(d)}:{" "}
                    {counts(log.days[d]) ? "practised" : "no practice"}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
        <dl className="stats">
          <div>
            <dt>Last 7 days</dt>
            <dd>{duration(thisWeek)}</dd>
            <small>
              {lastWeek >= 60
                ? thisWeek >= lastWeek
                  ? duration(thisWeek - lastWeek) + " more than the week before"
                  : duration(lastWeek - thisWeek) + " less than the week before"
                : "Hands on the keys"}
            </small>
          </div>
          <div>
            <dt>Loops played</dt>
            <dd>
              {sum(
                week.map((d) => log.days[d]),
                "loops"
              ).toLocaleString()}
            </dd>
            <small>In the last 7 days</small>
          </div>
          <div>
            <dt>Longest streak</dt>
            <dd>
              {best} day{best === 1 ? "" : "s"}
            </dd>
            <small>
              {current && current === best
                ? "You’re in it now"
                : "Worth beating"}
            </small>
          </div>
        </dl>
        <div className="heat">
          <div className="heat-grid" onPointerLeave={() => setHover(undefined)}>
            {cells.map((d, i) => {
              const starts = i % 7 === 0 && date(d).getDate() <= 7
              return (
                <i
                  key={d}
                  data-level={d > today ? undefined : level(d)}
                  data-today={d === today || undefined}
                  data-month={
                    starts
                      ? date(d).toLocaleDateString(undefined, {
                          month: "short",
                        })
                      : undefined
                  }
                  onPointerEnter={() => d <= today && setHover(d)}
                />
              )
            })}
          </div>
          <p>
            <b>{shownDay === today ? "Today" : long(shownDay)}</b>
            {shown
              ? ` ${duration(shown.practice)} of practice, ${duration(shown.active)} in the app, ${shown.loops} loop${shown.loops === 1 ? "" : "s"}`
              : " No practice"}
          </p>
        </div>
        {passages.length > 0 && (
          <>
            <h3 className="section-name">Most practised</h3>
            <ul className="drilled">
              {passages.map(({ r, s, total }) => (
                <li key={s.id}>
                  <button onClick={() => openSection(r.id, s.id)}>
                    <span>
                      <b>{s.name}</b>
                      <small>{r.title}</small>
                    </span>
                    <span className="meter">
                      <i
                        style={{ width: (total!.seconds / most) * 100 + "%" }}
                      />
                    </span>
                    <span className="amount">
                      {duration(total!.seconds)}
                      <small>
                        {s.bestRate
                          ? "Best " + Math.round(s.bestRate * 100) + "%"
                          : total!.loops + " loops"}
                      </small>
                    </span>
                    <Icon icon={ArrowRight01Icon} size={15} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="faint method">
          Practice counts looping, slowed-down playback, a connected piano, and
          the quiet minute after a loop while your hands are busy. It’s an
          estimate, and it stays on this Mac.
        </p>
      </div>
    </div>
  )
}
