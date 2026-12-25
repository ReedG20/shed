import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

if (process.platform !== "darwin") process.exit()
// The SDK on the build machine may be newer than the Macs we support.
const target =
  (process.arch === "arm64" ? "arm64" : "x86_64") + "-apple-macos14.0"
const headers = join(dirname(process.execPath), "../include/node")
if (!existsSync(join(headers, "node_api.h")))
  throw Error("Install Node.js with its development headers to build Shed.")
const work = mkdtempSync(join(tmpdir(), "shed-native-"))
const object = join(work, "bridge.o")
const run = (...args) => execFileSync("xcrun", args, { stdio: "inherit" })
try {
  mkdirSync("dist", { recursive: true })
  run(
    "clang",
    "-target",
    target,
    "-c",
    "-I",
    headers,
    "native/bridge.c",
    "-o",
    object
  )
  run(
    ...[
      "swiftc",
      "-target",
      target,
      "-emit-library",
      "native/Glass.swift",
      object,
    ],
    ...["-Xlinker", "-undefined", "-Xlinker", "dynamic_lookup"],
    ...["-o", "dist/native.node"]
  )
} finally {
  rmSync(work, { recursive: true, force: true })
}
