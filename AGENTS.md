# ineedaname

A Chrome extension for saving, finding and annotating web pages. The library lives in the browser; there is
no server yet.

## Adopted rules

Follow the rules in `.agents/atoms.md` as well as this file.

@.agents/atoms.md

## Layout

- `extension/`: the extension. See `extension/README.md`.
- `openspec/`: specs and planned changes.
- `docs/recommendations.md`: product decisions and their reasons. Record new decisions there.
- `docs/extension-requirements.md`, `docs/someday.md`: what is wanted now, and what is not planned yet.
- `imports/`: the user's private exports, ignored by git. Never copy anything from them into a tracked
  file, a test, a log or a reply.
