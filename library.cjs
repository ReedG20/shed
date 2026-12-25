// Each recording is a folder: its audio, waveform, cover and one JSON file.
const fs = require("node:fs/promises")
const { constants } = require("node:fs")
const { randomUUID } = require("node:crypto")
const { basename, extname, join } = require("node:path")
const { atomic, readJson } = require("./files.cjs")
const { run } = require("./engine.cjs")

const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const RATE = 8000
const BUCKET = RATE / 100 // peaks per second: 100

class Library {
  constructor(root, engine) {
    this.root = root
    this.engine = engine
    this.jobs = new Map()
  }
  folder(id) {
    if (!uuid.test(id)) throw Error("Unknown recording")
    return join(this.root, id)
  }
  async list() {
    await fs.mkdir(this.root, { recursive: true })
    const found = []
    for (const name of await fs.readdir(this.root)) {
      if (!uuid.test(name)) continue
      const record = await readJson(
        join(this.root, name, "recording.json"),
        null
      ).catch(() => null)
      if (record?.id === name) found.push(record)
    }
    return found.sort((a, b) => b.opened - a.opened)
  }
  async save(record) {
    const dir = this.folder(record.id)
    // Saving must not bring back a recording that was just moved to Trash.
    await fs.access(join(dir, "recording.json"))
    await atomic(join(dir, "recording.json"), record)
  }
  async file(id, name) {
    if (!/^(audio|cover|peaks)\.[a-z0-9]+$/.test(name)) throw Error("Not found")
    return join(this.folder(id), name)
  }
  cancel(job) {
    this.jobs.get(job)?.abort()
  }
  async add(job, source, progress) {
    const controller = new AbortController()
    this.jobs.set(job, controller)
    const { signal } = controller
    const id = randomUUID()
    // A dot folder is invisible to list() until everything is in place.
    const work = join(this.root, "." + id)
    await fs.mkdir(work, { recursive: true })
    try {
      const details = source.path
        ? await this.copy(source.path, work, signal, progress)
        : await this.download(source.url, work, signal, progress)
      progress("Drawing the waveform", 0.92)
      const duration = await this.peaks(join(work, details.audio), work, signal)
      if (duration < 0.5) throw Error("There’s no audio in that file.")
      const now = Date.now()
      const record = {
        id,
        ...details,
        duration,
        created: now,
        opened: now,
        sections: [],
      }
      await atomic(join(work, "recording.json"), record)
      signal.throwIfAborted()
      await fs.rename(work, this.folder(id))
      return record
    } catch (error) {
      if (signal.aborted) return null
      throw error
    } finally {
      this.jobs.delete(job)
      await fs.rm(work, { recursive: true, force: true })
    }
  }
  async copy(path, work, signal, progress) {
    progress("Importing", 0.2)
    if (!(await fs.stat(path)).isFile())
      throw Error("Choose an audio or video file.")
    const extension = extname(path).slice(1).toLowerCase()
    const title = basename(path, extname(path)).replace(/[_]+/g, " ").trim()
    // These seek accurately as they are. MP3 seeks by estimate, which would
    // put the loop and the notes out of step.
    if (["m4a", "wav", "flac"].includes(extension)) {
      const audio = "audio." + extension
      await fs.copyFile(path, join(work, audio), constants.COPYFILE_FICLONE)
      return { title, audio }
    }
    await this.encode(path, join(work, "audio.m4a"), signal)
    return { title, audio: "audio.m4a" }
  }
  async encode(from, to, signal) {
    await run(
      await this.engine.ffmpeg(),
      [
        ...["-v", "error", "-nostdin", "-i", from, "-map", "0:a:0", "-vn"],
        ...["-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", to],
      ],
      { signal }
    ).catch((error) => {
      throw /matches no streams/.test(error.message)
        ? Error("There’s no audio in that file.")
        : error
    })
  }
  async download(input, work, signal, progress) {
    const url = URL.parse(input)
    if (!url || !["http:", "https:"].includes(url.protocol) || url.username)
      throw Error("Paste a full link, like https://youtube.com/watch?v=…")
    if (!(await this.engine.ready())) throw Error("Set up transcription first.")
    progress("Finding the recording", 0.03)
    let details = {}
    await run(
      this.engine.python,
      [
        ...["-I", "-B", "-m", "yt_dlp", "--ignore-config", "--no-playlist"],
        ...["--no-cache-dir", "--newline", "--retries", "3"],
        ...["--socket-timeout", "20", "--max-filesize", "1G"],
        // Electron doubles as the JavaScript runtime YouTube needs.
        ...["--no-js-runtimes", "--js-runtimes", "node:" + process.execPath],
        ...["--ffmpeg-location", await this.engine.ffmpeg()],
        ...["-f", "bestaudio[ext=m4a]/bestaudio/best"],
        ...["--write-thumbnail", "--convert-thumbnails", "jpg"],
        ...["-o", "source.%(ext)s", "--no-simulate", "--progress"],
        "--progress-template",
        "download:SHED-PROGRESS %(progress._percent_str)s",
        "--print",
        "before_dl:SHED-INFO %(.{title,uploader,channel,artist,track,webpage_url,is_live})j",
        "--",
        url.href,
      ],
      {
        cwd: work,
        signal,
        env: { ELECTRON_RUN_AS_NODE: "1" },
        line: (text) => {
          const percent = /SHED-PROGRESS\s+([\d.]+)%/.exec(text)
          if (percent)
            progress("Downloading", 0.08 + Number(percent[1]) * 0.008)
          const info = /SHED-INFO (\{.*)$/.exec(text)
          if (info) details = JSON.parse(info[1])
        },
      }
    )
    const files = await fs.readdir(work)
    const name = files.find(
      (f) => f.startsWith("source.") && !/\.(jpg|png|webp|part)$/.test(f)
    )
    if (!name) throw Error("Nothing could be downloaded from that link.")
    let audio = "audio.m4a"
    if (name.endsWith(".m4a"))
      await fs.rename(join(work, name), join(work, audio))
    else {
      await this.encode(join(work, name), join(work, audio), signal)
      await fs.rm(join(work, name))
    }
    const picture = files.find((f) => /^source\..*jpg$/.test(f))
    if (picture) await fs.rename(join(work, picture), join(work, "cover.jpg"))
    return {
      title: details.track || details.title || url.hostname,
      artist:
        details.artist || details.channel || details.uploader || undefined,
      url: details.webpage_url || url.href,
      audio,
      cover: picture && "cover.jpg",
    }
  }
  // One loudness byte per 10 ms, enough to zoom into a single bar.
  async peaks(audio, work, signal) {
    const raw = await run(
      await this.engine.ffmpeg(),
      [
        ...["-v", "error", "-nostdin", "-i", audio, "-map", "0:a:0"],
        ...["-ac", "1", "-ar", String(RATE), "-f", "s16le", "-"],
      ],
      { signal }
    )
    const samples = raw.length >> 1
    const peaks = Buffer.alloc(Math.ceil(samples / BUCKET))
    let loudest = 1
    const values = new Uint16Array(peaks.length)
    for (let i = 0; i < samples; i++) {
      const v = Math.abs(raw.readInt16LE(i * 2))
      const b = Math.floor(i / BUCKET)
      if (v > values[b]) values[b] = v
      if (v > loudest) loudest = v
    }
    values.forEach((v, i) => (peaks[i] = Math.round((v / loudest) * 255)))
    await atomic(join(work, "peaks.bin"), peaks)
    return samples / RATE
  }
}
module.exports = { Library }
