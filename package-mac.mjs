// Builds release/Shed.app, signed ad hoc for this Mac. With --release, builds
// a signed and notarized disk image anyone can open, in release/v<version>.
import { packager } from "@electron/packager"
import { Resvg } from "@resvg/resvg-js"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { icon } from "./native/icon.mjs"

const root = import.meta.dirname
const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"))
const tmp = await mkdtemp(join(tmpdir(), "shed-build-"))
const dir = join(tmp, "app")
const release = process.argv.includes("--release")
const profile = process.env.SHED_NOTARY_PROFILE || "Shed"
const UV = {
  version: "0.14.0",
  arch: "aarch64",
  sha: "9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1",
}
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const run = (cmd, args, cwd = tmp) =>
  execFileSync(cmd, args, { cwd, stdio: "inherit" })
const notarytool = (...args) =>
  run("xcrun", ["notarytool", ...args, "--keychain-profile", profile])

/** A Finder window with the app on the left and Applications on the right. */
async function diskImage(app, dmg) {
  const art = (scale) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${640 * scale}" height="${400 * scale}" viewBox="0 0 640 400">
      <defs><linearGradient id="paper" x2=".3" y2="1"><stop stop-color="#fffaf3"/><stop offset="1" stop-color="#f6e2cc"/></linearGradient></defs>
      <rect width="640" height="400" fill="url(#paper)"/>
      <path d="M292 200h52m-17-17 17 17-17 17" fill="none" stroke="#c9501d" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="320" y="68" text-anchor="middle" font-family="Helvetica Neue" font-size="17" font-weight="500" fill="#5b3420">Drag Shed to Applications</text>
    </svg>`
    return new Resvg(svg).render().asPng()
  }
  await writeFile(join(tmp, "Install.png"), art(1))
  await writeFile(join(tmp, "Install@2x.png"), art(2))
  const settings = join(tmp, "installer.json")
  await writeFile(
    settings,
    JSON.stringify({
      title: "Shed",
      icon: join(tmp, "Shed.icns"),
      background: join(tmp, "Install.png"),
      "icon-size": 108,
      window: {
        position: { x: 240, y: 160 },
        size: { width: 640, height: 400 },
      },
      contents: [
        { x: 188, y: 196, path: app },
        { x: 452, y: 196, type: "link", path: "/Applications" },
      ],
    })
  )
  // Writes the Finder metadata directly, so no window opens.
  run("uvx", [
    "--from",
    "dmgbuild==1.6.7",
    "dmgbuild",
    "-s",
    settings,
    "Shed",
    dmg,
  ])
}

let identity
if (release) {
  if (process.arch !== "arm64")
    throw Error("Releases are built on Apple silicon.")
  const found = execFileSync(
    "security",
    ["find-identity", "-v", "-p", "codesigning"],
    {
      encoding: "utf8",
    }
  ).matchAll(/"(Developer ID Application: [^"]+)"/g)
  identity = process.env.SHED_SIGN_IDENTITY ?? [...found][0]?.[1]
  if (!identity)
    throw Error("Install a Developer ID Application certificate first.")
  // Find out about missing credentials now, not after the build.
  execFileSync(
    "xcrun",
    ["notarytool", "history", "--keychain-profile", profile],
    {
      stdio: ["ignore", "ignore", "inherit"],
    }
  )
}
try {
  run("bun", ["run", "build"], root)
  await mkdir(dir)
  for (const file of await readdir(root))
    if (
      file.endsWith(".cjs") ||
      ["dist", "engine", "NOTICES.md"].includes(file)
    )
      await cp(join(root, file), join(dir, file), { recursive: true })
  await rm(join(dir, "engine/__pycache__"), { recursive: true, force: true })
  if (process.arch === "arm64") {
    const name = `uv-${UV.arch}-apple-darwin`
    const response = await fetch(
      `https://github.com/astral-sh/uv/releases/download/${UV.version}/${name}.tar.gz`
    )
    const bytes = Buffer.from(await response.arrayBuffer())
    if (sha256(bytes) !== UV.sha)
      throw Error("The uv download doesn't match its checksum.")
    await writeFile(join(tmp, "uv.tar.gz"), bytes)
    run("tar", ["-xzf", "uv.tar.gz"])
    await mkdir(join(dir, "bin"))
    await cp(join(tmp, name, "uv"), join(dir, "bin/uv"))
  }
  // The window's code is already bundled. Only the main process needs these.
  const dependencies = Object.fromEntries(
    ["@anthropic-ai/claude-agent-sdk", "zod"].map((name) => [
      name,
      manifest.dependencies[name],
    ])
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
      // Local builds have no signature to match, so only releases update.
      updates: release,
    })
  )
  run(
    "bun",
    ["install", "--production", "--ignore-scripts", "--linker", "hoisted"],
    dir
  )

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
    appBundleId: "io.github.reedg20.shed",
    appCategoryType: "public.app-category.music",
    electronVersion: manifest.devDependencies.electron,
    icon: join(tmp, "Shed.icns"),
    // Python reads the engine and dyld loads the glass module from real files.
    asar: false,
    prune: false,
    appVersion: manifest.version,
    extendInfo: {
      LSMinimumSystemVersion: "14.0",
      ElectronSquirrelPreventDowngrades: true,
    },
    ...(release && {
      osxSign: { identity, continueOnError: false, hardenedRuntime: true },
      osxNotarize: { keychainProfile: profile },
    }),
  })
  const built = join(folder, "Shed.app")
  const out = join(root, "release", release ? "v" + manifest.version : ".")
  const app = join(root, "release/Shed.app")
  if (release) {
    run("codesign", ["--verify", "--deep", "--strict", built])
    run("xcrun", ["stapler", "validate", built])
    run("spctl", ["--assess", "--type", "execute", "--verbose=2", built])
    await rm(out, { recursive: true, force: true })
    await mkdir(out, { recursive: true })
    const dmg = join(out, "Shed-mac-arm64.dmg")
    await diskImage(built, dmg)
    run("codesign", ["--sign", identity, "--timestamp", dmg])
    notarytool("submit", dmg, "--wait")
    run("xcrun", ["stapler", "staple", dmg])
    run("spctl", [
      ...["--assess", "--type", "open", "--verbose=2"],
      ...["--context", "context:primary-signature", dmg],
    ])
    // What installed copies download to update themselves. See updates.cjs.
    const zip = join(out, "Shed-mac-arm64.zip")
    run("ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", built, zip])
    const { version } = manifest
    await writeFile(
      join(out, "updates.json"),
      JSON.stringify({
        currentRelease: version,
        releases: [
          {
            version,
            updateTo: {
              version,
              name: version,
              pub_date: new Date().toISOString(),
              url: `https://github.com/ReedG20/shed/releases/download/v${version}/Shed-mac-arm64.zip`,
            },
          },
        ],
      })
    )
    let sums = ""
    for (const file of [dmg, zip])
      sums += sha256(await readFile(file)) + "  " + basename(file) + "\n"
    await writeFile(join(out, "SHA256SUMS"), sums)
    console.log("\n" + dmg)
  } else {
    run("codesign", ["--force", "--deep", "--sign", "-", built])
    await rm(app, { recursive: true, force: true })
    await mkdir(join(root, "release"), { recursive: true })
    run("ditto", [built, app])
    run("codesign", ["--verify", "--deep", app])
    console.log("\n" + app)
  }
} finally {
  await rm(tmp, { recursive: true, force: true })
}
