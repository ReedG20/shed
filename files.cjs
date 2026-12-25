const fs = require("node:fs/promises")
const { createReadStream } = require("node:fs")
const { extname } = require("node:path")
const { randomUUID } = require("node:crypto")
const { Readable } = require("node:stream")

// Write beside the target and rename, so a crash never leaves half a file.
async function atomic(path, data) {
  const temporary = path + "." + randomUUID().slice(0, 8) + ".tmp"
  await fs.writeFile(
    temporary,
    Buffer.isBuffer(data) ? data : JSON.stringify(data)
  )
  await fs.rename(temporary, path)
}
async function readJson(path, fallback) {
  try {
    return JSON.parse(await fs.readFile(path, "utf8"))
  } catch (error) {
    if (error.code === "ENOENT") return fallback
    throw error
  }
}

const types = {
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  flac: "audio/flac",
  jpg: "image/jpeg",
  bin: "application/octet-stream",
}
// Chromium seeks by requesting byte ranges. Answer them, or a long recording
// behaves like a live stream that cannot be scrubbed.
async function streamMedia(path, request) {
  const file = await fs.stat(path)
  const type = types[extname(path).slice(1).toLowerCase()]
  if (!file.isFile() || !type) return new Response(null, { status: 404 })
  const headers = new Headers({
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
  })
  let start = 0,
    end = file.size - 1
  const range = request.headers.get("range")
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(range)
    if (match) {
      start = match[1]
        ? Number(match[1])
        : Math.max(0, file.size - Number(match[2]))
      if (match[1] && match[2]) end = Math.min(end, Number(match[2]))
    }
    if (!match || start > end) {
      headers.set("Content-Range", "bytes */" + file.size)
      return new Response(null, { headers, status: 416 })
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${file.size}`)
  }
  headers.set("Content-Length", String(end - start + 1))
  const body =
    request.method === "HEAD" || !file.size
      ? null
      : Readable.toWeb(createReadStream(path, { start, end }))
  return new Response(body, { headers, status: range ? 206 : 200 })
}
module.exports = { atomic, readJson, streamMedia }
