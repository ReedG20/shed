// Starts Shed with no visible window, on a library of its own.
import { _electron } from "@playwright/test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"

export const root = new URL("..", import.meta.url).pathname
export async function launch({ data, args = ["."], executablePath } = {}) {
  const temporary = !data
  data ??= await mkdtemp(join(tmpdir(), "shed-test-"))
  const env = {
    ...process.env,
    SHED_ENGINE_ROOT:
      process.env.SHED_ENGINE_ROOT ??
      join(homedir(), "Library/Application Support/Shed"),
  }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({
    cwd: root,
    executablePath,
    args: [
      ...(executablePath ? [] : args),
      "--shed-test",
      "--user-data-dir=" + data,
    ],
    env,
  })
  const page = await app.firstWindow()
  // Someone may be listening to something else on this Mac.
  const silent = await app.evaluate(
    ({ app, BrowserWindow }) =>
      app.commandLine.hasSwitch("mute-audio") &&
      BrowserWindow.getAllWindows().every((w) => w.webContents.isAudioMuted())
  )
  if (!silent) {
    await app.close()
    throw new Error("Test windows must be muted")
  }
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()))
  await page.waitForSelector("main header")
  return {
    app,
    page,
    data,
    errors,
    /** The composited window, native blur included. */
    async shot(path, settings) {
      const png = await app.evaluate(
        (_, settings) => globalThis.captureTestWindow(settings),
        settings
      )
      await writeFile(path, Buffer.from(png, "base64"))
    },
    resize: (width, height) =>
      app.evaluate(
        ({ BrowserWindow }, size) =>
          BrowserWindow.getAllWindows()
            .at(-1)
            .setSize(...size),
        [width, height]
      ),
    menu: (choice) =>
      app.evaluate((_, choice) => {
        globalThis.testMenu = (items) => {
          globalThis.lastMenu = items
          return choice
        }
      }, choice),
    command: (name) =>
      app.evaluate(
        ({ BrowserWindow }, command) =>
          BrowserWindow.getAllWindows()
            .at(-1)
            .webContents.send("shed:event", { type: "command", command }),
        name
      ),
    async close() {
      await app.close()
      if (temporary) await rm(data, { recursive: true, force: true })
    },
  }
}
