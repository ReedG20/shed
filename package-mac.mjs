// Builds release/Shed.app. Signed ad hoc, for this Mac.
import { packager } from "@electron/packager"
import { Resvg } from "@resvg/resvg-js"
import { execFileSync } from "node:child_process"
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { icon } from "./native/icon.mjs"

const root = import.meta.dirname
const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"))
const tmp = await mkdtemp(join(tmpdir(), "shed-build-"))
const dir = join(tmp, "app")
const run = (cmd, args, cwd = tmp) => execFileSync(cmd, args, { cwd, stdio: "inherit" })
try {
  run("bun", ["run", "build"], root)
  await mkdir(dir)
  for (const file of await readdir(root))
    if (file.endsWith(".cjs") || ["dist", "engine", "NOTICES.md"].includes(file))
      await cp(join(root, file), join(dir, file), { recursive: true })
  await rm(join(dir, "engine/__pycache__"), { recursive: true, force: true })
  // The window's code is already bundled. Only the main process needs these.
  const dependencies = Object.fromEntries(
    ["@anthropic-ai/claude-agent-sdk", "zod"].map((name) => [name, manifest.dependencies[name]])
  )
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({
      name: "shed",
      productName: "Shed",
      version: manifest.version,
      main: "main.cjs",
      dependencies,
      overrides: manifest.overrides,
    })
  )
  run("bun", ["install", "--production", "--ignore-scripts", "--linker", "hoisted"], dir)

  const iconset = join(tmp, "Shed.iconset")
  await mkdir(iconset)
  for (const size of [16, 32, 128, 256, 512])
    for (const scale of [1, 2])
      await writeFile(
        join(iconset, `icon_${size}x${size}${scale === 2 ? "@2x" : ""}.png`),
        new Resvg(icon(size * scale)).render().asPng()
      )
  run("iconutil", ["-c", "icns", iconset])

  const [folder] = await packager({
    dir,
    out: join(tmp, "out"),
    platform: "darwin",
    arch: process.arch,
    name: "Shed",
    appBundleId: "local.shed.mac",
    appCategoryType: "public.app-category.music",
    electronVersion: manifest.devDependencies.electron,
    icon: join(tmp, "Shed.icns"),
    // Python reads the engine and dyld loads the glass module from real files.
    asar: false,
    prune: false,
    osxSign: false,
  })
  const app = join(root, "release/Shed.app")
  run("codesign", ["--force", "--deep", "--sign", "-", join(folder, "Shed.app")])
  await rm(app, { recursive: true, force: true })
  await mkdir(join(root, "release"), { recursive: true })
  run("ditto", [join(folder, "Shed.app"), app])
  run("codesign", ["--verify", "--deep", app])
  console.log("\n" + app)
} finally {
  await rm(tmp, { recursive: true, force: true })
}
