# Shed

A Mac app for jazz pianists who learn from records. Drop in a recording, mark
the part you want to steal, and see exactly what was played, why it works and
how to practise it.

## Download

**[Download Shed for Mac](https://github.com/ReedG20/shed/releases/latest/download/Shed-mac-arm64.dmg)**

Open it and drag Shed to Applications. You need an Apple silicon Mac with macOS
14 or later.

- The first time, Shed downloads its transcription models (about 1 GB). They run
  on your Mac.
- To ask questions, install [Claude Code](https://claude.com/claude-code) and
  sign in. Shed runs the copy on your Mac. Everything else works without it.
- Shed updates itself. Version 0.1.0 does not, so replace it by hand once.

## Develop

```sh
bun install
bun run dev          # develop
bun run package:mac  # build release/Shed.app for this Mac
```

`bun run dev` opens Shed on your real library. Leave it open while you practise:
changes in `src` appear as you save, and changes to the `.cjs` files reopen the
window on the passage you were working on. Quit the installed Shed first, since
only one can be open.

You also need [uv](https://docs.astral.sh/uv/), Node.js with its headers, and
Xcode's command line tools.

To release, raise `version` in `package.json`, commit, and run
`bun run release:mac`. It signs with your Developer ID, notarizes, and leaves the
disk image, and the files installed copies update from, in `release/v<version>`. `SHED_NOTARY_PROFILE` names the credentials
saved by `xcrun notarytool store-credentials` (default `Shed`). Then publish it:

```sh
gh release create v0.2.0 release/v0.2.0/*
```

Installed copies look for a newer release when they open and every four hours.

## How it fits together

| Part                                          | Where                                               |
| --------------------------------------------- | --------------------------------------------------- |
| Windows, menus, IPC                           | `main.cjs`, `preload.cjs`                           |
| Recordings and YouTube import                 | `library.cjs`                                       |
| Transkun V2, Dettato 2.0.1, beat tracking     | `engine.cjs`, `engine/engine.py`                    |
| Claude Code and its tools                     | `claude.cjs`                                        |
| Updates                                       | `updates.cjs`                                       |
| Hands, theory, notation, MIDI, practice rules | `src/lib`                                           |
| Playback, sampled piano, MIDI keyboards       | `src/player.ts`, `src/synth.ts`, `src/piano.ts`     |
| Piano roll, sheet music, waveform             | `src/Roll.tsx`, `src/Sheet.tsx`, `src/Waveform.tsx` |

Everything you make is in `~/Library/Application Support/Shed`.

## Shortcuts

| Key         | Does                                                    |
| ----------- | ------------------------------------------------------- |
| Space       | Play or pause (⇧Space also returns to the start marker) |
| ↩           | Play again from the start marker                        |
| P           | Put the start marker at the playhead                    |
| R           | Switch between scrubbing and selecting                  |
| `[` `]`     | Start or end the passage at the playhead                |
| ⌘↵          | Transcribe the passage                                  |
| ← → (⇧)     | Move two seconds (half a second)                        |
| `-` `=` `0` | Slower, faster, full speed                              |
| L M B       | Loop, click, walking bass                               |
| S K         | Change the sound, show the keyboard                     |
| ↑ ↓ H ⌫ ⌘Z  | Fix the selected notes                                  |
| ⌘1 ⌘2 ⌘3    | Across, falling, sheet                                  |
| ⌘S ⌘P       | Show or hide the sidebar, the chat                      |
| ⇧⌘N O       | New chat, show or hide Claude’s marks                   |
| ⌘K ?        | Command palette, all shortcuts                          |

## Tests

```sh
bun run test:unit    # theory, notation, practice rules
bun run test         # also builds and runs the whole app in a hidden window
SHED_SHOTS=/tmp/shed node test/smoke.mjs   # the same, keeping screenshots
```
