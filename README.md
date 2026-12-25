# Shed

A Mac app for jazz pianists who learn from records. Drop in a recording, mark
the part you want to steal, and see exactly what was played, why it works and
how to practise it.

```sh
bun install
bun run dev          # develop
bun run package:mac  # build release/Shed.app
```

You need [uv](https://docs.astral.sh/uv/) for the transcription models (Shed
installs them on first use, about 1 GB) and
[Claude Code](https://claude.com/claude-code), signed in, for questions. Shed
runs the Claude Code on your Mac with your subscription. It never uses an API key.

## How it fits together

| Part | Where |
| --- | --- |
| Windows, menus, IPC | `main.cjs`, `preload.cjs` |
| Recordings and YouTube import | `library.cjs` |
| Transkun V2, Dettato 2.0.1, beat tracking | `engine.cjs`, `engine/engine.py` |
| Claude Code and its drawing tools | `claude.cjs` |
| Hands, theory, notation, MIDI, practice rules | `src/lib` |
| Playback, sampled piano, MIDI keyboards | `src/player.ts`, `src/synth.ts`, `src/piano.ts` |
| Piano roll, sheet music, waveform | `src/Roll.tsx`, `src/Sheet.tsx`, `src/Waveform.tsx` |

Everything you make is in `~/Library/Application Support/Shed`.

## Shortcuts

| Key | Does |
| --- | --- |
| Space | Play or pause (⇧Space also returns to the start marker) |
| ↩ | Play again from the start marker |
| P | Put the start marker at the playhead |
| R | Switch between scrubbing and selecting |
| `[` `]` | Start or end the passage at the playhead |
| ⌘↵ | Transcribe the passage |
| ← → (⇧) | Move two seconds (half a second) |
| `-` `=` `0` | Slower, faster, full speed |
| L M | Loop, click |
| S K | Change the sound, show the keyboard |
| ↑ ↓ H ⌫ ⌘Z | Fix the selected notes |
| ⌘1 ⌘2 ⌘3 | Across, falling, sheet |
| ⌘S ⌘P | Show or hide the sidebar, the chat |
| ⇧⌘N O | New chat, show or hide Claude’s marks |
| ⌘K | Command palette |

## Tests

```sh
bun run test:unit    # theory, notation, practice rules
bun run test         # also builds and runs the whole app in a hidden window
SHED_SHOTS=/tmp/shed node test/smoke.mjs   # the same, keeping screenshots
```
