const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  nativeTheme,
  net,
  protocol,
  screen,
  session,
  shell,
} = require("electron")
const { mkdir, writeFile } = require("node:fs/promises")
const { existsSync, readFileSync, writeFileSync } = require("node:fs")
const { basename, join, normalize, sep } = require("node:path")
const { pathToFileURL } = require("node:url")
app.setName("Shed")
const mac = process.platform === "darwin"
const testing = process.argv.includes("--shed-test")
// Tests run in a window nobody sees, with no Dock icon to steal focus.
if (testing && mac) app.setActivationPolicy("prohibited")
// Tests play recordings for real; keep them out of the user's headphones.
if (testing) {
  app.commandLine.appendSwitch("mute-audio")
  app.on("web-contents-created", (_, contents) => contents.setAudioMuted(true))
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
  return
}
protocol.registerSchemesAsPrivileged([
  {
    scheme: "shed",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      codeCache: true,
    },
  },
])

const { streamMedia } = require("./files.cjs")
const { Engine } = require("./engine.cjs")
const { Library } = require("./library.cjs")
const { Claude } = require("./claude.cjs")
const { Practice } = require("./practice.cjs")
const { Updates } = require("./updates.cjs")

const data = app.getPath("userData")
const engine = new Engine(data)
const library = new Library(join(data, "Library"), engine)
const claude = new Claude(join(data, "Claude"))
const practice = new Practice(join(data, "practice.json"))
const updates = new Updates()
const dev =
  !app.isPackaged &&
  process.argv.find((a) => /^http:\/\/127\.0\.0\.1:\d+\/$/.test(a))
const page = dev || "shed://app/index.html"

let owner, preferences
const native = () => require("./dist/native.node")
function glass(request) {
  if (!mac || !owner || owner.isDestroyed()) return false
  return native().glass(owner.getNativeWindowHandle(), request)
}
if (testing) {
  globalThis.testGlass = () => glass("inspect")
  globalThis.captureTestWindow = (settings) =>
    new Promise((resolve) =>
      native().capture(
        (settings ? preferences : owner).getNativeWindowHandle(),
        (png) => resolve(png)
      )
    )
}

// Only our own windows may call the main process, never an embedded frame.
const trusted = (event) =>
  [owner, preferences].some(
    (w) =>
      w && !w.isDestroyed() && event.senderFrame === w.webContents.mainFrame
  )
const handle = (name, work) =>
  ipcMain.handle("shed:" + name, async (event, ...args) => {
    if (!trusted(event)) throw Error("Not allowed")
    try {
      return { value: await work(event, ...args) }
    } catch (error) {
      // Electron wraps thrown errors in its own wording. Return them plainly.
      return { error: error?.message || "Something went wrong." }
    }
  })
const tell = (event) => {
  if (owner && !owner.isDestroyed()) owner.webContents.send("shed:event", event)
}

handle("list", () => library.list())
/** Writes under way. Quitting waits for them, or the last edit is lost. */
const writes = new Set()
const finish = (work) => {
  writes.add(work)
  return work.finally(() => writes.delete(work))
}
handle("save", (_, record) => finish(library.save(record)))
handle("add", (_, job, source) =>
  library.add(job, source, (label, value) =>
    tell({ type: "import", job, label, value })
  )
)
handle("cancel", (_, job) => library.cancel(job))
handle("trash", async (_, id) => shell.trashItem(library.folder(id)))
handle("reveal", (_, id) => shell.showItemInFolder(library.folder(id)))
handle("choose", async () => {
  const result = await dialog.showOpenDialog(owner, {
    properties: ["openFile"],
    message: "Choose a recording",
    filters: [
      {
        name: "Audio and video",
        extensions: [
          ...["m4a", "mp3", "wav", "aif", "aiff", "flac", "ogg", "opus", "aac"],
          ...["mp4", "mov", "webm", "mkv", "m4v"],
        ],
      },
    ],
  })
  return result.filePaths[0] ?? null
})
handle("transcribe", async (_, job, record, request) => {
  const audio = await library.file(record.id, record.audio)
  return engine.transcribe(
    audio,
    { ...request, band: record.band === true, duration: record.duration },
    ({ stage, value }) => tell({ type: "transcribe", job, stage, value })
  )
})
handle("engine", async () => ({
  ready: await engine.ready(),
  installing: !!engine.installing,
}))
handle("setup", () =>
  engine.setup((label, value) => {
    for (const w of [owner, preferences])
      if (w && !w.isDestroyed())
        w.webContents.send("shed:event", { type: "setup", label, value })
  })
)
handle("claudeStatus", () => claude.status())
handle("models", async () => {
  await mkdir(claude.cwd, { recursive: true })
  return claude.models()
})
handle("ask", async (_, request) => {
  await mkdir(claude.cwd, { recursive: true })
  const emit = (event) =>
    tell({ ...event, kind: event.type, type: "claude", job: request.id })
  if (testing && globalThis.testAsk) return globalThis.testAsk(request, emit)
  return claude.ask(request, emit)
})
handle("update", () => updates.ready)
handle("restart", () => updates.install())
handle("stop", (_, id) => claude.stop(id))
handle("practice", () => practice.read())
handle("practiced", (_, day, change) => finish(practice.add(day, change)))
handle("export", async (_, name, bytes) => {
  const clean = basename(name).replace(/[/:\\]/g, "-")
  const path = testing
    ? join(data, clean)
    : (
        await dialog.showSaveDialog(owner, {
          defaultPath: join(app.getPath("downloads"), clean),
        })
      ).filePath
  if (!path) return false
  await writeFile(path, Buffer.from(bytes))
  if (!testing) shell.showItemInFolder(path)
  return true
})
handle("print", async (_, name) => {
  const pdf = await owner.webContents.printToPDF({
    printBackground: false,
    pageSize: "Letter",
    preferCSSPageSize: true,
  })
  const clean = basename(name).replace(/[/:\\]/g, "-")
  const path = testing
    ? join(data, clean)
    : (
        await dialog.showSaveDialog(owner, {
          defaultPath: join(app.getPath("downloads"), clean),
        })
      ).filePath
  if (!path) return false
  await writeFile(path, pdf)
  if (!testing) shell.showItemInFolder(path)
  return true
})
handle("openLink", (_, href) => {
  const link = URL.parse(href)
  if (link && ["http:", "https:"].includes(link.protocol))
    return shell.openExternal(link.href)
})
handle("menu", (event, items, anchor) => {
  if (testing) return globalThis.testMenu?.(items) ?? null
  return new Promise((resolve) => {
    const template = (rows) =>
      rows.map(
        ({
          label,
          id,
          checked,
          enabled,
          children,
          sublabel,
          header,
          accelerator,
        }) => {
          if (label === "-") return { type: "separator" }
          if (header) return { type: "header", label, enabled: false }
          return {
            label,
            sublabel,
            accelerator,
            registerAccelerator: false,
            enabled: enabled !== false,
            ...(checked === undefined ? {} : { type: "checkbox", checked }),
            ...(children
              ? { submenu: template(children) }
              : { id, click: () => resolve(id) }),
          }
        }
      )
    Menu.buildFromTemplate(template(items)).popup({
      window: BrowserWindow.fromWebContents(event.sender),
      ...(anchor && Number.isInteger(anchor.x) && Number.isInteger(anchor.y)
        ? anchor
        : {}),
      callback: () => setImmediate(() => resolve(null)),
    })
  })
})
handle("glass", (event, rect) => {
  if (!mac || event.sender !== owner?.webContents) return false
  if (!rect) return glass("hide")
  const scale = event.sender.getZoomFactor()
  const placement = { dark: rect.dark === true }
  for (const k of ["x", "y", "width", "height", "radius"]) {
    if (!Number.isFinite(rect[k])) return false
    placement[k] = rect[k] * scale
  }
  return glass(JSON.stringify(placement))
})
ipcMain.on("shed:appearance", (event, theme) => {
  if (trusted(event) && ["dark", "light", "system"].includes(theme))
    nativeTheme.themeSource = theme
})
ipcMain.on("shed:settings", (event) => trusted(event) && openSettings())

const material = {
  backgroundColor: mac ? "#00000000" : "#2b2b2b",
  // The renderer dims the tints on blur. Keep the material live behind them.
  ...(mac && { vibrancy: "sidebar", visualEffectState: "active" }),
  titleBarStyle: "hidden",
  webPreferences: {
    preload: join(__dirname, "preload.cjs"),
    // A loop keeps its timing while you sit at the piano with Shed covered.
    backgroundThrottling: false,
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
  },
}
function guard(window) {
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }))
  window.webContents.on("will-navigate", (event) => {
    if (event.url !== window.webContents.getURL()) event.preventDefault()
  })
}
const frame = join(data, "window.json")
/** Reopen where the window was, unless that display is gone. */
function placement() {
  try {
    const saved = JSON.parse(readFileSync(frame, "utf8"))
    const area = screen.getDisplayMatching(saved).workArea
    if (
      saved.width >= 940 &&
      saved.height >= 620 &&
      saved.x < area.x + area.width - 80 &&
      saved.x + saved.width > area.x + 80 &&
      saved.y >= area.y - 1 &&
      saved.y < area.y + area.height - 80
    )
      return saved
  } catch {}
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  return {
    width: Math.min(1440, width - 40),
    height: Math.min(900, height - 40),
  }
}
function openWindow() {
  const window = new BrowserWindow({
    ...material,
    show: false,
    ...(testing ? { width: 1440, height: 900 } : placement()),
    minWidth: 940,
    minHeight: 620,
    trafficLightPosition: { x: 18, y: 19 },
  })
  guard(window)
  if (!testing) window.once("ready-to-show", () => window.show())
  owner = window
  window.webContents.on("did-start-navigation", (event) => {
    if (event.isMainFrame && !event.isSameDocument) glass("hide")
  })
  window.on("close", () => {
    glass("hide")
    if (!testing) writeFileSync(frame, JSON.stringify(window.getNormalBounds()))
  })
  window.once("closed", () => {
    owner = undefined
    claude.stopAll()
    if (preferences && !preferences.isDestroyed()) preferences.close()
  })
  window.loadURL(page)
}
function openSettings() {
  if (preferences && !preferences.isDestroyed()) {
    if (!testing) preferences.show()
    return
  }
  preferences = new BrowserWindow({
    ...material,
    show: false,
    title: "Settings",
    width: 560,
    height: 580,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    trafficLightPosition: { x: 18, y: 18 },
  })
  guard(preferences)
  const window = preferences
  if (!testing) window.once("ready-to-show", () => window.show())
  window.loadURL(page + "#settings")
}
app.on("second-instance", () => {
  if (testing || !owner || owner.isDestroyed()) return
  if (owner.isMinimized()) owner.restore()
  owner.show()
  owner.focus()
})

app.whenReady().then(() => {
  const dist = join(__dirname, "dist")
  protocol.handle("shed", async (request) => {
    const missing = () => new Response(null, { status: 404 })
    try {
      const { hostname, pathname } = new URL(request.url)
      if (hostname === "app") {
        const path = normalize(join(dist, decodeURIComponent(pathname)))
        if (!path.startsWith(dist + sep) || !existsSync(path)) return missing()
        return net.fetch(pathToFileURL(path).href)
      }
      if (hostname === "library") {
        const [, id, name] = pathname.split("/")
        return await streamMedia(await library.file(id, name), request)
      }
    } catch {}
    return missing()
  })
  // A connected keyboard is the only device Shed asks for.
  const allowed = (_, permission) => permission === "midi"
  session.defaultSession.setPermissionCheckHandler(allowed)
  session.defaultSession.setPermissionRequestHandler(
    (contents, permission, done) => done(allowed(contents, permission))
  )
  const send = (command) => () => tell({ type: "command", command })
  if (mac)
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: "Shed",
          submenu: [
            { role: "about" },
            {
              label: "Check for Updates…",
              click: () => updates.check(true),
            },
            { type: "separator" },
            { label: "Settings…", accelerator: "Cmd+,", click: openSettings },
            { type: "separator" },
            { role: "hide" },
            { role: "hideOthers" },
            { role: "unhide" },
            { type: "separator" },
            { role: "quit" },
          ],
        },
        {
          label: "File",
          submenu: [
            { label: "New Study", accelerator: "Cmd+N", click: send("new") },
            {
              label: "New Chat",
              accelerator: "Cmd+Shift+N",
              click: send("newchat"),
            },
            {
              label: "Open Recording…",
              accelerator: "Cmd+O",
              click: send("open"),
            },
            { type: "separator" },
            {
              label: "Export MIDI…",
              accelerator: "Cmd+Shift+E",
              click: send("midi"),
            },
            { label: "Export MusicXML…", click: send("musicxml") },
            {
              label: "Export PDF…",
              accelerator: "Cmd+Shift+P",
              click: send("pdf"),
            },
            { type: "separator" },
            { role: "close" },
          ],
        },
        { role: "editMenu" },
        {
          label: "View",
          submenu: [
            {
              label: "Notes Across",
              accelerator: "Cmd+1",
              click: send("across"),
            },
            {
              label: "Notes Falling",
              accelerator: "Cmd+2",
              click: send("falling"),
            },
            {
              label: "Sheet Music",
              accelerator: "Cmd+3",
              click: send("sheet"),
            },
            { type: "separator" },
            {
              label: "Toggle Sidebar",
              accelerator: "Cmd+S",
              click: send("sidebar"),
            },
            { label: "Toggle Chat", accelerator: "Cmd+P", click: send("chat") },
            // Chop answers to these too, and other apps have taught them.
            ...[
              ["Cmd+\\", "sidebar"],
              ["Cmd+B", "sidebar"],
              ["Cmd+Shift+\\", "chat"],
              ["Cmd+J", "chat"],
            ].map(([accelerator, command]) => ({
              label: command,
              accelerator,
              visible: false,
              acceleratorWorksWhenHidden: true,
              click: send(command),
            })),
            {
              label: "Library",
              accelerator: "Cmd+Shift+K",
              click: send("library"),
            },
            {
              label: "Command Palette",
              accelerator: "Cmd+K",
              click: send("palette"),
            },
            { type: "separator" },
            ...(app.isPackaged
              ? []
              : [{ role: "reload" }, { role: "toggleDevTools" }]),
            { role: "togglefullscreen" },
          ],
        },
        { role: "windowMenu" },
        {
          role: "help",
          submenu: [
            {
              label: "Keyboard Shortcuts",
              accelerator: "Cmd+/",
              click: send("shortcuts"),
            },
          ],
        },
      ])
    )
  openWindow()
  if (!testing) updates.start((version) => tell({ type: "update", version }))
  if (testing) globalThis.openSettings = openSettings
  app.on("activate", () => {
    if (!owner || owner.isDestroyed()) openWindow()
    else if (!testing) owner.show()
  })
})
app.on("window-all-closed", () => app.quit())
app.on("will-quit", (event) => {
  if (writes.size) {
    event.preventDefault()
    void Promise.allSettled(writes).then(() => app.quit())
    return
  }
  engine.stop()
  claude.stopAll()
})
