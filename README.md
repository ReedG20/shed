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
- Shed does not update itself yet. Look here for new versions.

## Develop

```sh
bun install
bun run dev          # develop
bun run package:mac  # build release/Shed.app for this Mac
```

You also need [uv](https://docs.astral.sh/uv/), Node.js with its headers, and
Xcode's command line tools.

To release, raise `version` in `package.json`, commit, and run
`bun run release:mac`. It signs with your Developer ID, notarizes, and leaves the
disk image in `release/v<version>`. `SHED_NOTARY_PROFILE` names the credentials
saved by `xcrun notarytool store-credentials` (default `Shed`). Then publish it:

```sh
gh release create v0.1.0 release/v0.1.0/*
```

## How it fits together

| Part                                          | Where                                               |
| --------------------------------------------- | --------------------------------------------------- |
| Windows, menus, IPC                           | `main.cjs`, `preload.cjs`                           |
| Recordings and YouTube import                 | `library.cjs`                                       |
| Transkun V2, Dettato 2.0.1, beat tracking     | `engine.cjs`, `engine/engine.py`                    |
| Claude Code and its drawing tools             | `claude.cjs`                                        |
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
| L M         | Loop, click                                             |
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
