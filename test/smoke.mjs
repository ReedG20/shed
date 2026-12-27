// The whole workflow, start to finish, in a window that never appears.
// Uses the installed transcription models. Claude's replies are scripted.
import assert from "node:assert/strict"
import { mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { launch } from "./app.mjs"
import { render, score } from "./fixture.mjs"

const shots = process.env.SHED_SHOTS
if (shots) await mkdir(shots, { recursive: true })
const packaged = process.env.SHED_APP
const data = await mkdtemp(join(tmpdir(), "shed-smoke-"))
const wav = join(data, "Two Five One.wav")
await render(wav)
let t = await launch({ data, executablePath: packaged })
let { page } = t
const step = (name) => console.log("✓ " + name)
const shot = async (name) => {
  if (!shots) return
  await page.waitForTimeout(350)
  await t.shot(join(shots, name + ".png"))
}
const saved = async () => {
  await page.waitForTimeout(800)
  const library = join(data, "Library")
  const [id] = (await readdir(library)).filter((n) => !n.startsWith("."))
  return (
    id &&
    JSON.parse(await readFile(join(library, id, "recording.json"), "utf8"))
  )
}
const key = (k) => page.keyboard.press(k)

try {
  // ---- empty states
  await page.waitForSelector(".homebox")
  assert.equal(await page.locator(".bin").count(), 1, "no recent recording yet")
  await shot("01-home")
  await page.click("aside >> text=Library")
  await page.waitForSelector("text=Nothing in the shed yet")
  await page.click("aside >> text=Practice")
  await page.waitForSelector("text=starts a streak")
  await t.command("midi")
  await page.waitForSelector(".notice >> text=Open a transcribed passage first")
  await page.click(".notice button")
  await key("Meta+[")
  await page.waitForSelector("text=Nothing in the shed yet")
  step("empty states and history")

  // ---- bad input stays recoverable
  await t.command("new")
  await page.fill(".homebox textarea", join(data, "missing.wav"))
  await key("Enter")
  await page.waitForSelector(".import[role=alert]")
  await page.click('[aria-label="Dismiss"]')
  await page.waitForSelector(".import", { state: "detached" })
  step("a missing file is reported and dismissed")

  // ---- import
  await page.fill(".homebox textarea", wav)
  await key("Enter")
  await page.waitForSelector(".wave", { timeout: 60000 })
  assert.equal(await page.inputValue(".window-title input"), "Two Five One")
  assert.ok(
    await page.isDisabled(".presets button >> nth=0"),
    "nothing to ask about yet"
  )
  await shot("02-fresh")
  step("import")

  // ---- choose a passage by dragging, then by keyboard
  const wave = await page.locator(".wave").boundingBox()
  const y = wave.y + wave.height - 45
  const time = async () => {
    const [m, s] = (await page.locator(".clock > span").innerText()).split(":")
    return m * 60 + Number(s)
  }
  const drag = async (from, to) => {
    await page.mouse.move(wave.x + wave.width * from, y)
    await page.mouse.down()
    await page.mouse.move(wave.x + wave.width * to, y, { steps: 5 })
    await page.mouse.up()
    await page.waitForTimeout(80)
  }
  await drag(0.4, 0.7)
  assert.equal(await page.locator(".big").count(), 0, "dragging only scrubs")
  assert.ok((await time()) > 5, "the playhead follows the drag")
  await page.keyboard.down("Shift")
  await drag(0.2, 0.4)
  await page.keyboard.up("Shift")
  await page.waitForSelector(".big")
  await page.click("text=Clear selection")
  await page.click("text=Select a passage")
  await drag(0.4, 0.7)
  const length = Number.parseFloat(await page.locator(".big").innerText())
  assert.ok(length > 2.4 && length < 3.3, "dragged about 30%: " + length)
  await key("Escape")
  await page.waitForSelector("text=Find the part")
  await key("r")
  await page.waitForSelector(
    '.tools-choice [aria-checked="true"] >> text=Scrub'
  )
  await page.mouse.click(wave.x + 1, y)
  await key("[")
  for (let i = 0; i < 6; i++) await key("ArrowRight")
  await key("]")
  await page.waitForSelector(".big")
  await shot("03-chosen")
  step("passages by drag and by keyboard")

  // ---- handles let go, and dragging to the side scrolls
  const chosen = async () =>
    Number.parseFloat(await page.locator(".big").innerText())
  await key("Escape")
  await page.keyboard.down("Shift")
  await drag(0.3, 0.6)
  await page.keyboard.up("Shift")
  await page.waitForSelector(".big")
  const before = await chosen()
  await page.mouse.move(wave.x + wave.width * 0.6, y)
  await page.mouse.down()
  await page.mouse.move(wave.x + wave.width * 0.7, y, { steps: 4 })
  // The release goes missing, as it can over another window.
  await page.evaluate(
    ([x, y]) =>
      document.querySelector(".wave").dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: x,
          clientY: y,
          buttons: 0,
          bubbles: true,
        })
      ),
    [wave.x + wave.width * 0.7, y]
  )
  await page.waitForTimeout(80)
  const dropped = await chosen()
  assert.ok(Math.abs(dropped - before - 0.95) < 0.2, before + " to " + dropped)
  await page.mouse.move(wave.x + wave.width * 0.9, y, { steps: 4 })
  await page.mouse.up()
  assert.equal(await chosen(), dropped, "the handle does not follow the mouse")
  await key("Escape")
  await page.mouse.move(wave.x + wave.width * 0.02, y)
  await page.keyboard.down("Control")
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -20)
  await page.keyboard.up("Control")
  await page.keyboard.down("Shift")
  await page.mouse.move(wave.x + wave.width * 0.3, y)
  await page.mouse.down()
  await page.mouse.move(wave.x + wave.width - 4, y, { steps: 5 })
  await page.waitForTimeout(3500)
  await page.mouse.up()
  await page.keyboard.up("Shift")
  await page.waitForTimeout(80)
  assert.ok((await chosen()) > 6, "a drag reaches past the view")
  await shot("03b-scrolled")
  await page.mouse.move(wave.x + wave.width * 0.5, y)
  await page.keyboard.down("Control")
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 40)
  await page.keyboard.up("Control")
  await key("Escape")
  await page.mouse.click(wave.x + 1, y)
  await key("[")
  for (let i = 0; i < 6; i++) await key("ArrowRight")
  await key("]")
  await page.waitForSelector(".big")
  step("handles let go and drags scroll")

  // ---- transcribe with both models and check them against the truth
  const compare = (take) => {
    const right = score.filter(([at, pitch]) =>
      take.notes.some(
        (n) => n.pitch === pitch && Math.abs(n.start - 0.3 - at * 0.5) < 0.09
      )
    ).length
    return { recall: right / score.length, extra: take.notes.length - right }
  }
  await key("Meta+Enter")
  await page.waitForSelector(".roll canvas", { timeout: 180000 })
  let r = await saved()
  assert.equal(r.sections.length, 1)
  const first = compare(r.sections[0].takes.transkun)
  assert.ok(
    first.recall > 0.9 && first.extra < 5,
    "transkun " + JSON.stringify(first)
  )
  await t.menu("dettato")
  await page.click("button:has-text('Transkun V2')")
  await page.waitForSelector(
    "button:has-text('Dettato 2.0.1'):not(:has(.spinner))",
    { timeout: 180000 }
  )
  r = await saved()
  const second = compare(r.sections[0].takes.dettato)
  assert.ok(
    second.recall > 0.9 && second.extra < 5,
    "dettato " + JSON.stringify(second)
  )
  await t.menu("transkun")
  await page.click("button:has-text('Dettato 2.0.1')")
  await page.waitForSelector("button:has-text('Transkun V2')")
  const hands = r.sections[0].takes.transkun.notes
  assert.ok(
    hands.filter((n) => n.pitch >= 71).every((n) => n.hand === "R"),
    "melody in the right hand"
  )
  assert.ok(
    hands.filter((n) => n.pitch <= 53).every((n) => n.hand === "L"),
    "voicings in the left"
  )
  await shot("04-across")
  step(
    `transcription: Transkun ${Math.round(first.recall * 100)}%, Dettato ${Math.round(second.recall * 100)}%`
  )

  // ---- playback
  const near = async (goal, why) => {
    await page.waitForTimeout(80)
    const now = await time()
    assert.ok(Math.abs(now - goal) < 0.35, `${why}: ${now}, not ${goal}`)
  }
  await page.mouse.click(wave.x + wave.width * 0.3, y)
  await page.waitForTimeout(80)
  const from = await time()
  await key(" ")
  await page.waitForTimeout(1100)
  assert.ok((await time()) > from + 0.5, "the playhead moves")
  await key("Enter")
  await near(from, "Return plays again from the marker")
  await page.waitForTimeout(900)
  await key(" ")
  assert.ok((await time()) > from + 0.4, "pausing stays in place")
  await key("Enter")
  await page.waitForTimeout(700)
  await key("Shift+ ")
  await near(from, "⇧Space goes back to the marker")
  await page.waitForSelector('[aria-label="Play"]')
  await key("ArrowRight")
  await key("p")
  await key("Enter")
  await near(from + 2, "P moves the marker")
  await key("-")
  await key("-")
  await page.waitForSelector(".transport .value >> text=90%")
  await key("0")
  await t.menu("50")
  await page.click(".transport .value >> nth=0")
  await page.waitForSelector(".transport .value >> text=50%")
  await key("0")
  await key(" ")
  step("playback and speed")

  // ---- a loop wraps, and playing from beyond it does not
  const roll = await page.locator(".roll canvas").boundingBox()
  await page.mouse.move(roll.x + 120, roll.y + 10)
  await page.mouse.down()
  await page.mouse.move(roll.x + 200, roll.y + 10, { steps: 4 })
  await page.mouse.up()
  await key(" ")
  await page.waitForTimeout(3500)
  assert.ok((await time()) < 3, "the loop wraps")
  await page.mouse.click(wave.x + wave.width * 0.6, y)
  const beyond = await time()
  await page.waitForTimeout(900)
  assert.ok((await time()) > beyond + 0.3, "plays on from outside the loop")
  await key("Enter")
  await page.waitForTimeout(200)
  await key("Shift+ ")
  await key("Escape")
  await key(" ")
  await key("m")
  await key("s")
  await page.waitForSelector(".sound >> text=Both")
  await page.waitForTimeout(1200)
  await key(" ")
  await key("m")
  await key("s")
  await key("s")
  await key("0")
  await key("Escape")
  step("start marker, loop, click and piano")

  // ---- correct the transcription
  await key("Meta+a")
  await page.waitForSelector(".context-token")
  const count = hands.length
  assert.match(
    await page.locator(".context-token").innerText(),
    new RegExp(count + " notes")
  )
  await key("ArrowUp")
  r = await saved()
  assert.equal(r.sections[0].takes.transkun.notes[0].pitch, hands[0].pitch + 1)
  await key("Meta+z")
  await key("Backspace")
  await page.waitForSelector("text=No piano notes were found here")
  await key("Meta+z")
  r = await saved()
  assert.deepEqual(
    r.sections[0].takes.transkun.notes,
    hands,
    "undo restores every note"
  )
  step("note edits and undo")

  // ---- ask Claude
  await t.app.evaluate(() => {
    globalThis.testAsk = async (request, emit) => {
      globalThis.asked = request
      const ids = request.notes.map((n) => n.id)
      emit({ type: "step", id: "s1", label: "Marking the music" })
      emit({
        type: "chords",
        chords: [
          { id: "c1", start: 0.3, end: 2.3, symbol: "Dm7", roman: "ii7" },
          { id: "c2", start: 2.3, end: 4.3, symbol: "G7b9", roman: "V7" },
          {
            id: "c3",
            start: 4.3,
            end: request.end,
            symbol: "Cmaj7",
            roman: "Imaj7",
          },
        ],
      })
      emit({
        type: "overlay",
        overlay: {
          id: "a1",
          label: "Dm7 in root position",
          detail: "Every chord tone, stacked.",
          tint: "blue",
          notes: ids.slice(0, 5),
          noteLabels: { [ids[0]]: "1" },
          links: [{ from: ids[0], to: ids[8] }],
        },
      })
      emit({
        type: "overlay",
        overlay: {
          id: "a2",
          label: "The turnaround",
          tint: "amber",
          notes: [],
          range: [2.3, 4.3],
        },
      })
      emit({ type: "stepDone", id: "s1" })
      emit({
        type: "exercise",
        exercise: {
          id: "e1",
          title: "Shells through the ii–V–I",
          why: "Just the thirds and sevenths.",
          steps: ["Left hand alone.", "Add the melody."],
          key: "C major",
          tempo: 240,
          meter: 4,
          chords: [{ beat: 0, symbol: "Dm7" }],
          notes: [
            { pitch: 53, beat: 0, beats: 2, hand: "L" },
            { pitch: 60, beat: 0, beats: 2, hand: "L" },
            { pitch: 53, beat: 2, beats: 2, hand: "L" },
            { pitch: 59, beat: 2, beats: 2, hand: "L" },
          ],
        },
      })
      emit({
        type: "text",
        text: `A plain **ii–V–I**. It opens with [a root-position Dm7](#a1), then [this note](#${ids[2]}) leads into [the turnaround](#t=2.3-4.3).`,
      })
      emit({
        type: "questions",
        questions: ["What would a tritone sub sound like?"],
      })
      return { session: "session-1" }
    }
  })
  await page.click(".presets button >> nth=0")
  await page.waitForSelector(".follow-ups")
  const asked = await t.app.evaluate(() => globalThis.asked)
  assert.match(asked.prompt, /<transcription>[\s\S]*n1=/)
  assert.equal(asked.notes.length, count)
  await shot("06-answer")
  await page.click(".music-link >> nth=0")
  await page.waitForSelector(".lesson >> text=Every chord tone")
  await shot("07-mark")
  await page.click('[aria-label="Next mark"]')
  await page.waitForSelector(".lesson >> text=The turnaround")
  await key("Escape")
  await page.waitForSelector(".lesson", { state: "detached" })
  await page.click(".music-link >> nth=1")
  await page.waitForSelector(".context-token >> text=1 note")
  await page.fill(".chat textarea", "Why this one?")
  await key("Enter")
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".follow-ups").length === 1 &&
      document.querySelectorAll(".sent").length === 2
  )
  const followed = await t.app.evaluate(() => globalThis.asked)
  assert.equal(followed.session, "session-1")
  assert.ok(
    !followed.prompt.includes("<transcription>"),
    "the notes are not sent twice"
  )
  assert.match(followed.prompt, /selected these notes/)
  assert.equal(followed.marks, 2, "new marks continue the numbering")
  step("asking, marks, walkthrough and follow-ups")

  // ---- marks hide by themselves, with the chat, and with a new chat
  const toggle = (on) =>
    page.waitForSelector(`.marks-toggle[aria-pressed="${on}"]`)
  await page.click(".marks-toggle")
  await toggle(false)
  await shot("07b-marks-hidden")
  await page.click("text=Show these marks >> nth=-1")
  await toggle(true)
  await t.command("chat")
  await toggle(false)
  await page.click(".marks-toggle")
  await toggle(true)
  await t.command("chat")
  await toggle(true)
  await page.click("text=New chat")
  await page.waitForSelector(".chat-empty")
  await page.waitForSelector(".marks-toggle", { state: "detached" })
  await page.waitForFunction(() =>
    document.activeElement?.matches(".chat textarea")
  )
  await shot("07c-new-chat")
  await page.fill(".chat textarea", "A fresh question")
  await key("Enter")
  await page.waitForSelector(".follow-ups")
  const fresh = await t.app.evaluate(() => globalThis.asked)
  assert.equal(fresh.session, undefined, "a new chat is a new session")
  assert.match(fresh.prompt, /<transcription>/)
  r = await saved()
  assert.equal(r.sections[0].chats.length, 1)
  await t.menu("open:" + r.sections[0].chats[0].id)
  await page.click(".chat-header button >> nth=0")
  await page.waitForFunction(
    () => document.querySelectorAll(".sent").length === 2
  )
  r = await saved()
  assert.equal(r.sections[0].chats.length, 1)
  assert.equal(r.sections[0].session, "session-1")
  await page.evaluate(() => document.activeElement?.blur())
  step("hiding marks, new chats and going back to old ones")

  // ---- a single moment can be marked, and marks can be cleared
  const opened = await t.app.evaluate(() => {
    globalThis.scripted = globalThis.testAsk
    globalThis.testAsk = async (request, emit) => {
      globalThis.asked = request
      if (/simpler/i.test(request.prompt)) {
        const left = request.notes.filter((n) => n.hand === "L")
        const [a, b] = [left[0], left[1]]
        emit({
          type: "version",
          version: {
            id: "v" + request.nextVersion,
            title: "Shell voicings",
            detail: "Only thirds and sevenths in the left hand.",
            notes: [
              ...request.notes.filter((n) => n.hand === "R"),
              { ...a, id: "r1", pitch: 53 },
              { ...b, id: "r2", pitch: 60 },
            ].sort((x, y) => x.start - y.start),
          },
        })
        emit({
          type: "overlay",
          overlay: {
            id: "a9",
            label: "The new shell",
            tint: "green",
            notes: ["r1", "r2"],
          },
        })
        emit({ type: "text", text: "Now just [the shell](#r1,r2)." })
        return { session: "session-1" }
      }
      emit({
        type: "overlay",
        overlay: {
          id: "a5",
          label: "That hit",
          tint: "pink",
          notes: [],
          range: [3.3, 3.3],
        },
      })
      emit({ type: "text", text: "Hear [that hit](#a5) and [this](#t=4.3)." })
      return { session: "session-1" }
    }
    return globalThis.asked.notes.length
  })
  await page.fill(".chat textarea", "Where is the hit?")
  await key("Enter")
  await page.click(".music-link >> text=that hit")
  await near(3.3, "a mark without a length can be opened")
  await page.waitForSelector(".lesson >> text=That hit")
  await shot("07d-one-moment")
  await page.click('[aria-label="Loop this mark"]')
  await page.waitForTimeout(2600)
  const looping = await time()
  assert.ok(looping > 2.7 && looping < 4.4, "a moment loops: " + looping)
  await page.click('[aria-label="Pause"]')
  await page.click(".music-link >> text=that hit")
  await t.command("sheet")
  await page.waitForSelector(".mark-chip >> text=That hit")
  await shot("07e-one-moment-sheet")
  await t.command("falling")
  await shot("07f-one-moment-falling")
  await t.command("across")
  await page.click('.music-link >> text="this"')
  await near(4.3, "a link to one time goes there")
  await t.menu("chords")
  await page.click(".layers")
  r = await saved()
  assert.equal(r.sections[0].chordsHidden, true)
  await page.click(".layers")
  r = await saved()
  assert.equal(r.sections[0].chordsHidden, undefined)
  await t.menu("clear")
  await page.click(".layers")
  await page.waitForSelector(".marks-toggle", { state: "detached" })
  await shot("07g-cleared")
  await page.evaluate(() => document.activeElement?.blur())
  await key("Meta+z")
  await toggle(true)
  await page.click(".layers")
  await page.waitForSelector(".marks-toggle", { state: "detached" })
  await t.menu("clearchords")
  await page.click(".layers")
  await page.waitForSelector(".layers", { state: "detached" })
  r = await saved()
  assert.equal(r.sections[0].chords, undefined)
  assert.ok(r.sections[0].messages.some((m) => m.overlays && m.cleared))
  await page.click("text=Show these marks >> nth=-1")
  await toggle(true)
  await key("Meta+z")
  r = await saved()
  assert.equal(r.sections[0].chords.length, 3, "chords come back")
  step("single moments, hiding and clearing")

  // ---- Claude writes a version and the original stays
  await page.fill(".chat textarea", "Give me simpler voicings")
  await key("Enter")
  await page.waitForSelector(".version >> text=Shell voicings")
  await page.waitForSelector(".take-name >> text=Shell voicings")
  await page.waitForSelector(".sound >> text=Piano")
  r = await saved()
  assert.equal(r.sections[0].model, "v1")
  assert.deepEqual(r.sections[0].takes.transkun.notes, hands, "untouched")
  assert.ok(r.sections[0].takes.v1.notes.length < opened)
  await shot("07h-version")
  await page.click(".version button >> text=Show original")
  await page.waitForSelector(".take-name >> text=Transkun V2")
  await page.waitForSelector(".sound >> text=Recording")
  await page.fill(".chat textarea", "What did they really play?")
  await key("Enter")
  await page.waitForFunction(
    () => document.querySelectorAll(".sent").length === 5
  )
  await page.waitForSelector(".music-link >> text=that hit >> nth=1")
  const back = await t.app.evaluate(() => globalThis.asked)
  assert.equal(back.session, "session-1")
  assert.match(back.prompt, /<transcription>/, "the original is sent again")
  assert.deepEqual(back.notes, hands, "and it is the original")
  await page.click(".music-link >> text=the shell")
  await t.menu("transkun")
  await page.click(".version button")
  await page.waitForSelector(".take-name >> text=Shell voicings")
  await t.menu("delete")
  await page.click(".toolbar button:has(.take-name)")
  await page.waitForSelector(".take-name >> text=Transkun V2")
  await page.waitForSelector(".version", { state: "detached" })
  await page.evaluate(() => document.activeElement?.blur())
  await key("Meta+z")
  await page.waitForSelector(".take-name >> text=Shell voicings")
  await t.menu("transkun")
  await page.click(".toolbar button:has(.take-name)")
  await page.waitForSelector(".sound >> text=Recording")
  await t.app.evaluate(() => (globalThis.testAsk = globalThis.scripted))
  step("versions, and back to the original")

  // ---- a click on a note while playing goes there, and the page follows
  const playing = () => page.waitForSelector('[aria-label="Pause"]')
  await key("Escape")
  await t.command("sheet")
  await page.waitForSelector(".sheet .engraving .note")
  await page.waitForTimeout(400)
  const late = hands.findLast((n) => n.start > 6 && n.hand === "R")
  await page.click(`.wave`, { position: { x: 4, y: wave.height - 45 } })
  const playhead = () =>
    page.locator(".sheet-playhead").evaluate((e) => {
      const r = e.getBoundingClientRect()
      return e.hidden ? null : [r.x + r.width / 2, r.y, r.height]
    })
  const rest = await playhead()
  assert.ok(rest && rest[2] > 60, "the playhead spans both staves")
  await key(" ")
  await playing()
  await page.waitForTimeout(900)
  const moved = await playhead()
  assert.ok(moved[0] > rest[0] + 10 || moved[1] > rest[1], "it moves")
  await page
    .locator(`.sheet .note[id="${late.id}"] .notehead`)
    .click({ force: true })
  await near(late.start, "clicking a written note plays from it")
  await playing()
  await shot("09b-sheet-playing")
  await key(" ")
  await page
    .locator(`.sheet .note[id="${late.id}"] .notehead`)
    .click({ force: true })
  await page.waitForTimeout(100)
  const head = await page
    .locator(`.sheet .note[id="${late.id}"] .notehead`)
    .boundingBox()
  const line = await playhead()
  assert.ok(
    Math.abs(line[0] - head.x - head.width / 2) < 12,
    `the playhead is on the note: ${line[0]}, ${head.x}`
  )
  await key("Escape")
  // In a narrow window the music takes a second line.
  await t.resize(1080, 620)
  await page.waitForFunction(
    () => document.querySelectorAll(".sheet .system").length > 1
  )
  await page.waitForTimeout(600)
  const below = await page
    .locator(".sheet .system >> nth=1")
    .evaluate((e) => [...e.querySelectorAll(".note")].map((n) => n.id))
  // A chord held over the barline is written here but was struck before.
  const above = await page
    .locator(".sheet .system >> nth=0")
    .evaluate((e) => [...e.querySelectorAll(".note")].map((n) => n.id))
  const opening = hands.find(
    (n) => below.includes(n.id) && !above.includes(n.id)
  )
  await page
    .locator(`.sheet .note[id="${opening.id}"] .notehead`)
    .first()
    .click({ force: true })
  await page.waitForTimeout(500)
  await page.waitForSelector('[aria-label="Play"]')
  await near(opening.start, "clicking a note moves there while paused")
  const [x2, y2, h2] = await playhead()
  const box = await page
    .locator(`.sheet .note[id="${opening.id}"] .notehead`)
    .first()
    .boundingBox()
  const staves = await page.locator(".sheet .system >> nth=1").evaluate((e) => {
    const all = [...e.querySelectorAll(".staff > path")].map((p) =>
      p.getBoundingClientRect()
    )
    return [
      Math.min(...all.map((r) => r.top)),
      Math.max(...all.map((r) => r.bottom)),
    ]
  })
  assert.ok(
    Math.abs(y2 - staves[0]) < 20 && Math.abs(y2 + h2 - staves[1]) < 20,
    `the playhead is on the second line: ${y2}, ${h2}, ${staves}`
  )
  assert.ok(
    Math.abs(x2 - box.x - box.width / 2) < 12,
    `and on its first note: ${x2}, ${box.x}`
  )
  await shot("09c-second-line")
  await t.resize(1440, 900)
  await page.waitForTimeout(600)
  await key("Escape")
  await t.command("across")
  await page.waitForTimeout(200)
  await page.click(`.wave`, { position: { x: 4, y: wave.height - 45 } })
  await key(" ")
  await playing()
  const area = await page.locator(".roll canvas").boundingBox()
  // Find the note through its tooltip, since the roll is a canvas.
  let hit
  for (let dy = 80; dy < area.height && !hit; dy += 6) {
    await page.mouse.move(area.x + area.width * 0.7, area.y + dy)
    if (await page.locator(".tip").count()) hit = dy
  }
  assert.ok(hit, "a note is under the pointer")
  await page.mouse.click(area.x + area.width * 0.7, area.y + hit)
  await page.waitForTimeout(80)
  assert.ok((await time()) > 3.5, "clicking a note in the roll plays from it")
  await playing()
  await key(" ")
  await key("Escape")
  step("playing from a clicked note, and the sheet playhead")

  // ---- exercises play and move through keys
  await page.locator('[aria-label="Play exercise"]').last().click()
  await page.waitForSelector('[aria-label="Stop"].round')
  await page.waitForSelector('[aria-label="Stop"].round', {
    state: "detached",
    timeout: 10000,
  })
  await page.locator('[aria-label="Next key"]').last().click()
  await page.waitForSelector(".exercise .stepper b >> text=F major")
  step("exercises")

  // ---- the other views, transposition, exports
  await t.command("falling")
  await shot("08-falling")
  await t.command("sheet")
  await page.waitForSelector(".sheet .engraving .note")
  assert.ok((await page.locator(".sheet .note").count()) >= count)
  await page.waitForSelector(".sheet .mark-chip")
  await page.waitForTimeout(300)
  assert.equal(
    await page.evaluate(() => {
      const view = document.querySelector(".sheet").getBoundingClientRect()
      return [...document.querySelectorAll(".mark-chip")].filter((e) => {
        const r = e.getBoundingClientRect()
        return r.top < view.top || r.right > view.right
      }).length
    }),
    0,
    "every label is on the page"
  )
  await shot("09-sheet")
  await page.click('[aria-label="Transpose up"]')
  await page.waitForSelector(".toolbar >> text=D♭ major")
  await page.waitForSelector(".sound >> text=Piano")
  await page.click('[aria-label="Reset transposition"]')
  await page.waitForSelector(".sound >> text=Recording")
  for (const kind of ["midi", "musicxml", "pdf"]) await t.command(kind)
  const files = async () =>
    (await readdir(data)).filter((f) => /\.(mid|musicxml|pdf)$/.test(f))
  for (let i = 0; i < 60 && (await files()).length < 3; i++)
    await page.waitForTimeout(100)
  const names = await files()
  assert.equal(names.length, 3, names.join())
  for (const [ext, magic] of [
    ["mid", "MThd"],
    ["musicxml", "<?xm"],
    ["pdf", "%PDF"],
  ]) {
    const bytes = await readFile(
      join(
        data,
        names.find((n) => n.endsWith(ext))
      )
    )
    assert.equal(bytes.subarray(0, 4).toString(), magic)
    assert.ok(bytes.length > 300)
  }
  if (shots)
    await import("node:fs/promises").then((fs) =>
      fs.copyFile(
        join(
          data,
          names.find((n) => n.endsWith("pdf"))
        ),
        join(shots, "sheet.pdf")
      )
    )
  step("views, transposition and exports")

  // ---- palette, both appearances, smallest window
  await t.command("palette")
  await page.waitForSelector("dialog.command-menu")
  await page.keyboard.type("dark")
  await key("Enter")
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "dark"
  )
  await t.command("across")
  await shot("10-dark")
  // Looking for the appearance you already have must not offer to clear marks.
  await t.command("palette")
  await page.waitForSelector("dialog.command-menu")
  await page.keyboard.type("light")
  await page.waitForSelector(".command-menu >> text=Use light appearance")
  await key("Enter")
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "light"
  )
  await t.command("palette")
  await page.waitForSelector("dialog.command-menu")
  await page.keyboard.type("light")
  await page.waitForTimeout(100)
  assert.equal(await page.locator(".command-menu >> text=Clear").count(), 0)
  await key("Escape")
  await toggle(true)
  await t.command("palette")
  await page.waitForSelector("dialog.command-menu")
  await page.keyboard.type("dark")
  await key("Enter")
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "dark"
  )
  // Each stop is a width where a pane or a label drops out.
  for (const width of [1250, 1165, 1080, 1050, 970, 940]) {
    await t.resize(width, 620)
    // The sidebar slides, so wait for it before measuring.
    await page.waitForTimeout(600)
    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll(".toolbar, .transport")]
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className)
    )
    assert.deepEqual(overflow, [], "controls fit a window " + width + " wide")
    assert.ok(
      await page
        .locator(".marks-toggle span")
        .evaluate((e) => e.scrollWidth <= e.clientWidth),
      "Marks is written out or left out, " + width + " wide"
    )
  }
  assert.ok(await page.isVisible(".marks-toggle svg"), "marks can be hidden")
  assert.ok(await page.isVisible(".layers svg"), "and cleared")
  await shot("11-smallest")
  await t.resize(1440, 900)
  step("palette, dark appearance and smallest window")

  // ---- shortcuts, from the button and from the keyboard
  await page.click('header [aria-label="Keyboard shortcuts"]')
  await page.waitForSelector(".shortcuts >> text=Play again from the start")
  await shot("13-shortcuts")
  await t.resize(940, 620)
  await page.waitForTimeout(500)
  assert.ok(
    await page.evaluate(() => {
      const e = document.querySelector(".shortcuts-body")
      return e.scrollWidth <= e.clientWidth
    }),
    "every shortcut can be scrolled to"
  )
  await shot("14-shortcuts-smallest")
  await t.resize(1440, 900)
  await key("Escape")
  await page.waitForSelector(".shortcuts", { state: "detached" })
  await page.evaluate(() => document.activeElement?.blur())
  await key("?")
  await page.click(".shortcuts >> text=Search all commands")
  await page.waitForSelector(".command-menu input")
  assert.equal(await page.locator(".shortcuts").count(), 0)
  await key("Escape")
  step("shortcuts card")

  // ---- practice was counted, and everything survives a restart
  await page.click("aside >> text=Practice")
  await page.waitForTimeout(400)
  await shot("12-practice")
  assert.deepEqual(t.errors, [])
  await t.close()
  const log = JSON.parse(await readFile(join(data, "practice.json"), "utf8"))
  const [today] = Object.values(log.days)
  assert.ok(today.practice > 5 && today.loops >= 1, JSON.stringify(today))
  assert.ok(Object.values(today.sections)[0].loops >= 1)
  t = await launch({ data, executablePath: packaged })
  page = t.page
  await page.click("text=Pick up where you left off")
  await page.waitForSelector(".reply >> nth=1")
  assert.equal(await page.locator(".sent").count(), 5)
  step("practice tracking and restart")

  // ---- tidy up inside the app
  await t.menu("delete")
  await page.click(".passage-row button", { button: "right" })
  await page.click(".danger")
  await page.waitForSelector(".passage-row", { state: "detached" })
  r = await saved()
  assert.equal(r.sections.length, 0)
  step("deleting a passage")
  assert.deepEqual(t.errors, [])
  console.log("\nAll good.")
} catch (error) {
  if (shots) await t.shot(join(shots, "failure.png")).catch(() => {})
  console.error("page errors:", t.errors)
  throw error
} finally {
  await t.close().catch(() => {})
  await rm(data, { recursive: true, force: true })
}
