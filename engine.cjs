// Owns the Python side: a private environment, one warm worker, and ffmpeg.
const { spawn } = require("node:child_process")
const { createInterface } = require("node:readline")
const { randomUUID } = require("node:crypto")
const { existsSync } = require("node:fs")
const fs = require("node:fs/promises")
const { homedir, tmpdir } = require("node:os")
const { join } = require("node:path")

const source = join(__dirname, "engine")
// SHED_TOOLS lets a test pretend this Mac has nothing installed.
const search = process.env.SHED_TOOLS?.split(":") ?? [
  "/opt/homebrew/bin",
  "/usr/local/bin",
  join(homedir(), ".local/bin"),
  join(homedir(), ".cargo/bin"),
]
// The packaged app brings its own uv, so a new Mac needs nothing else.
const bundled = join(__dirname, "bin/uv")
const find = (name) =>
  search.map((dir) => join(dir, name)).find((path) => existsSync(path))

// Never pass the user's shell environment to a downloader or model.
function environment(extra = {}) {
  return {
    HOME: homedir(),
    USER: process.env.USER,
    TMPDIR: tmpdir(),
    LANG: "en_US.UTF-8",
    PATH: [...search, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":"),
    ...extra,
  }
}

function run(command, args, { signal, line, env, cwd, input } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      signal,
      env: environment(env),
      stdio: [input ? "pipe" : "ignore", "pipe", "pipe"],
    })
    const out = []
    let error = ""
    if (line)
      for (const stream of [child.stdout, child.stderr])
        createInterface({ input: stream }).on("line", line)
    child.stdout.on("data", (d) => out.push(d))
    child.stderr.on("data", (d) => (error = (error + d).slice(-4000)))
    child.on("error", reject)
    child.on("close", (code) =>
      code === 0
        ? resolve(Buffer.concat(out))
        : reject(
            Error(
              error
                .trim()
                .split("\n")
                .filter((l) => !/^WARNING/.test(l))
                .at(-1) || command + " failed"
            )
          )
    )
  })
}

class Engine {
  constructor(data) {
    // Tests can borrow an installed engine without borrowing its library.
    this.root = process.env.SHED_ENGINE_ROOT || data
    this.home = join(this.root, "engine")
    this.python = join(this.home, "bin/python")
    this.marker = join(this.home, "shed-requirements.txt")
    this.pending = new Map()
  }
  get env() {
    return {
      HF_HOME: join(this.root, "models/hf"),
      TORCH_HOME: join(this.root, "models/torch"),
      HF_HUB_DISABLE_TELEMETRY: "1",
      PYTHONDONTWRITEBYTECODE: "1",
    }
  }
  async ready() {
    try {
      const [installed, wanted] = await Promise.all([
        fs.readFile(this.marker, "utf8"),
        fs.readFile(join(source, "requirements.txt"), "utf8"),
      ])
      return installed === wanted && existsSync(this.python)
    } catch {
      return false
    }
  }
  async ffmpeg() {
    const installed = find("ffmpeg")
    if (installed) return installed
    const folder = join(
      this.home,
      "lib/python3.12/site-packages/imageio_ffmpeg/binaries"
    )
    const name = (await fs.readdir(folder).catch(() => [])).find((f) =>
      f.startsWith("ffmpeg")
    )
    if (!name) throw Error("Set up transcription first.")
    return join(folder, name)
  }
  setup(progress) {
    this.installing ??= this.install(progress).finally(() => {
      this.installing = undefined
    })
    return this.installing
  }
  async install(progress) {
    const uv = existsSync(bundled) ? bundled : find("uv")
    if (!uv)
      throw Error(
        "Shed uses uv to install its models. Run “brew install uv” in Terminal, then try again."
      )
    this.stop()
    await fs.mkdir(this.root, { recursive: true })
    const { bavail, bsize } = await fs.statfs(this.root)
    if (!existsSync(this.python) && bavail * bsize < 2e9)
      throw Error("Free up about 2 GB of disk space, then try again.")
    await fs.rm(this.marker, { force: true })
    if (!existsSync(this.python)) {
      progress("Preparing Python", 0.03)
      await run(uv, ["venv", "--python", "3.12", "--clear", this.home])
    }
    progress("Downloading PyTorch and the models", 0.08)
    let packages = 0
    await run(
      uv,
      [
        "pip",
        "install",
        "--python",
        this.python,
        "-r",
        join(source, "requirements.txt"),
        ...(find("ffmpeg") ? [] : ["imageio-ffmpeg==0.6.0"]),
      ],
      {
        line: (text) => {
          if (/^\s*Downloaded /.test(text))
            progress(
              "Downloading PyTorch and the models",
              Math.min(0.6, 0.08 + ++packages * 0.03)
            )
        },
      }
    )
    const labels = {
      transkun: "Loading Transkun V2",
      dettato: "Downloading Dettato 2.0.1",
      beats: "Downloading the beat tracker",
    }
    await this.request({ cmd: "prepare" }, (event) =>
      progress(labels[event.stage], 0.65 + event.value * 0.33)
    )
    await fs.copyFile(join(source, "requirements.txt"), this.marker)
    progress("Ready", 1)
  }
  start() {
    if (this.child) return this.child
    const child = spawn(this.python, ["-I", join(source, "engine.py")], {
      env: environment(this.env),
      stdio: ["pipe", "pipe", "pipe"],
    })
    this.child = child
    let error = ""
    child.stderr.on("data", (d) => (error = (error + d).slice(-3000)))
    child.stdin.on("error", () => {})
    const ended = (message) => {
      if (this.child === child) this.child = undefined
      for (const [id, job] of this.pending)
        if (job.child === child) {
          this.pending.delete(id)
          job.reject(Error(message))
        }
    }
    child.on("error", (e) => ended(e.message))
    child.on("close", (code, signal) =>
      ended(
        signal === "SIGKILL"
          ? "macOS stopped the model to free memory. Close some apps and try again."
          : error.trim().split("\n").at(-1) ||
              "The transcription engine stopped."
      )
    )
    createInterface({ input: child.stdout }).on("line", (line) => {
      const event = JSON.parse(line)
      const job = this.pending.get(event.id)
      if (!job) return
      if (event.event === "progress") return job.progress?.(event)
      this.pending.delete(event.id)
      this.rest()
      if (event.event === "error") job.reject(Error(event.message))
      else job.resolve(event)
    })
    return child
  }
  // Two models hold over a gigabyte. Give it back after a quiet spell.
  rest() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      if (!this.pending.size) this.stop()
    }, 10 * 60_000)
    this.timer.unref()
  }
  request(message, progress) {
    clearTimeout(this.timer)
    const id = randomUUID()
    const child = this.start()
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, progress, child })
      child.stdin.write(JSON.stringify({ ...message, id }) + "\n")
    })
  }
  async transcribe(audio, { start, end, model, band, duration }, progress) {
    if (!(await this.ready())) throw Error("Set up transcription first.")
    if (!["transkun", "dettato"].includes(model)) throw Error("Unknown model")
    // The beat tracker needs a running start to find the bar.
    const from = Math.max(0, start - 14)
    const to = Math.min(duration, end + 8)
    const work = await fs.mkdtemp(join(tmpdir(), "shed-"))
    try {
      const wav = join(work, "clip.wav")
      await run(await this.ffmpeg(), [
        ...["-v", "error", "-nostdin", "-ss", String(from)],
        ...["-t", String(to - from), "-i", audio],
        ...["-vn", "-ar", "44100", "-ac", "2", wav],
      ])
      const { notes, pedals, beats, downbeats, seconds } = await this.request(
        { cmd: "transcribe", wav, offset: from, start, end, model, band },
        progress
      )
      return { notes, pedals, beats, downbeats, seconds }
    } finally {
      await fs.rm(work, { recursive: true, force: true })
    }
  }
  stop() {
    this.child?.kill()
    this.child = undefined
  }
}
module.exports = { Engine, run }
