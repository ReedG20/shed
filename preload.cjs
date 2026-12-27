const { contextBridge, ipcRenderer, webUtils } = require("electron")

window.addEventListener("DOMContentLoaded", () => {
  const root = document.documentElement
  const focus = () =>
    root.toggleAttribute("data-inactive", !document.hasFocus())
  window.addEventListener("focus", focus)
  window.addEventListener("blur", focus)
  focus()
  // Keep the native material in the same appearance as the page.
  const sync = () =>
    ipcRenderer.send("shed:appearance", root.dataset.appearance)
  new MutationObserver(sync).observe(root, {
    attributeFilter: ["data-appearance"],
  })
  sync()
})

// A context menu follows the pointer, even when a different button has focus.
let contextMenu = false
window.addEventListener(
  "contextmenu",
  () => {
    contextMenu = true
    setTimeout(() => (contextMenu = false), 0)
  },
  true
)

const call = async (name, ...args) => {
  const { value, error } = await ipcRenderer.invoke("shed:" + name, ...args)
  if (error) throw Error(error)
  return value
}
const expose = [
  ...["list", "save", "add", "cancel", "trash", "reveal", "choose"],
  ...["transcribe", "engine", "setup", "claudeStatus", "models", "ask"],
  ...["stop", "practice", "practiced", "export", "print", "openLink", "glass"],
  ...["update", "restart"],
]
contextBridge.exposeInMainWorld("shed", {
  ...Object.fromEntries(
    expose.map((name) => [name, (...args) => call(name, ...args)])
  ),
  path: (file) => webUtils.getPathForFile(file),
  openSettings: () => ipcRenderer.send("shed:settings"),
  menu(items) {
    const button =
      !contextMenu &&
      document.activeElement?.closest("button")?.getBoundingClientRect()
    return call(
      "menu",
      items,
      button
        ? { x: Math.round(button.left), y: Math.round(button.bottom + 4) }
        : null
    )
  },
  on(callback) {
    const listener = (_, event) => callback(event)
    ipcRenderer.on("shed:event", listener)
    return () => ipcRenderer.removeListener("shed:event", listener)
  },
})
