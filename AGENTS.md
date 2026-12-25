# Working on Shed

- The look is shared with Chop. `src/shell.css`, `composer.css`, `chat.css` and
  `commands.css` came from it. Put new styles in `study.css` or `pages.css`.
- Test in the hidden window (`test/app.mjs`, `--shed-test`). Never put windows
  on the user's screen or take focus.
- Tests must be silent. `--shed-test` mutes the app and `test/app.mjs` refuses
  to run without it. Never play audio through the user's speakers.
- Check a change in light and dark, at 940 × 620, with an empty library, and
  from the keyboard.
- Use Hugeicons for icons. Text characters only for shortcuts.
- Use native menus for quick choices. Settings stay in their own window.
- Avoid class names that are Tailwind utilities (`ring`, `fixed`, `table`).
- Note ids start with `n` (Transkun) or `d` (Dettato). `carry` in
  `src/lib/ask.ts` moves marks between the two.
- Claude's tools draw on the music and nothing else. Do not give it files or a shell.
- Do not commit recordings or transcriptions of them.
- After a visible change, run `bun run package:mac` and link the app.
