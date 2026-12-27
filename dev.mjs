// Runs Shed from source. Changes in src show up as you save. Changes to the
// main process (*.cjs) reopen the window where you left it.
import { spawn } from "node:child_process"
import { watch } from "node:fs"
import electron from "electron"
import { createServer } from "vite"

delete process.env.ELECTRON_RUN_AS_NODE
const server = await createServer({ server: { host: "127.0.0.1" } })
await server.listen()

let child
let restarting = false
let stopping = false
function open() {
  const opened = Date.now()
  child = spawn(electron, [".", server.resolvedUrls.local[0]], {
    stdio: "inherit",
  })
  child.on("exit", async (code) => {
    if (restarting && !stopping) {
      restarting = false
      return open()
    }
    if (!stopping && !code && Date.now() - opened < 1500)
      console.log("\nShed is already open. Quit it, then run this again.")
    await server.close()
    process.exit(code ?? 0)
  })
}
open()

let timer
watch(import.meta.dirname, (_, file) => {
  if (!file?.endsWith(".cjs")) return
  clearTimeout(timer)
  timer = setTimeout(() => {
    if (restarting) return
    console.log(file + " changed. Reopening Shed.")
    restarting = true
    child.kill()
  }, 300)
})
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    stopping = true
    child.kill()
  })
