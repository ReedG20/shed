// Downloads new versions in the background and installs them on quit. Only
// released builds update: macOS checks that both carry the same signature.
const { app, autoUpdater, dialog, shell } = require("electron")
const { updates } = require("./package.json")

const PAGE = "https://github.com/ReedG20/shed/releases/latest"
const FEED = PAGE + "/download/updates.json"
const EVERY = 4 * 60 * 60 * 1000

class Updates {
  /** The version waiting to be installed. */
  ready = null
  busy = false
  asked = false
  enabled = app.isPackaged && process.platform === "darwin" && updates === true

  start(tell) {
    if (!this.enabled) return
    autoUpdater.setFeedURL({ url: FEED, serverType: "json" })
    const settle = (message, detail) => {
      this.busy = false
      if (this.asked) void dialog.showMessageBox({ message, detail })
      this.asked = false
    }
    autoUpdater.on("update-not-available", () =>
      settle("Shed is up to date", `You have version ${app.getVersion()}.`)
    )
    // Offline is normal. Only say so to someone who asked.
    autoUpdater.on("error", (error) => {
      console.error(error)
      settle(
        "Couldn’t update Shed",
        /read-only volume/.test(error.message)
          ? "Move Shed to your Applications folder, then try again."
          : "Check your connection and try again later."
      )
    })
    autoUpdater.on("update-downloaded", (_, notes, name) => {
      this.ready = name || "new"
      settle(
        `Shed ${name} is ready`,
        "Restart from the sidebar, or it installs when you quit."
      )
      tell(this.ready)
    })
    this.check()
    setInterval(() => this.check(), EVERY).unref()
  }
  check(asked = false) {
    if (!this.enabled) return asked && shell.openExternal(PAGE)
    this.asked ||= asked
    if (this.busy) return
    if (this.ready) {
      if (asked)
        void dialog.showMessageBox({
          message: `Shed ${this.ready} is ready`,
          detail: "Restart from the sidebar, or it installs when you quit.",
        })
      this.asked = false
      return
    }
    this.busy = true
    autoUpdater.checkForUpdates()
  }
  install() {
    if (this.ready) autoUpdater.quitAndInstall()
  }
}
module.exports = { Updates }
