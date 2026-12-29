# Contributing

Thanks for taking a look. This repo covers both reverse-engineering notes for the ZUOYA GMK104
(`docs/`, `screen-re/`, `zmk-port/`) and **Keeb Control**, the Linux GUI in `gui/`.

## Development setup

```bash
cd gui
npm install
npm start          # Electron app
```

Native dependencies (`node-hid`, `sharp`) ship N-API prebuilds, and `build.npmRebuild` is `false`
in `gui/package.json`, so `npm run dist` works even if the checkout path contains spaces (e.g.
`ZUOYA GMK104`). Compiler headers (`libusb-1.0-0-dev`, `libudev-dev`, `pkg-config`,
`build-essential`) are only needed if you force a from-source node-gyp rebuild — do that from a
space-free path because node-gyp rejects spaces.

Hardware access on Linux: install `linux/92-zuoya-via.rules` (or use the app's permission
diagnostics) and make sure `/dev/hidraw*` for the keyboard is readable/writable by your user.
See `gui/README.md` for the current permission notes.

## Before opening a PR

Run all three from `gui/`:

```bash
npm test           # unit suite (offline; no keyboard needed)
npm run lint       # ESLint
npm run format:check
```

`npm run format` auto-formats with Prettier. New pure logic (codecs, parsers, helpers) should
come with a `test-*.js` file using `node:test` and be added to the `test` script in
`gui/package.json`. Device I/O stays in `gui/main.js` / `gui/src/` (Node side); the renderer only
talks through `window.zuoya` (see `gui/preload.cjs`).

## Hardware changes

- Prefer the reversible, read-only probes first (`npm run doctor`, `npm run ota-probe`,
  `npm run permissions`).
- Do not add writes that leave the keyboard in a changed state; restore original keycodes /
  lighting values after tests, and document what was verified on which firmware version.
- Record hardware findings in `TODO.md` / `gui/README.md` so the next person knows what was
  actually tested versus implemented offline.
- **Track B (ZMK flashing)**: read `docs/10-flash-runbook.md` first. Never flash without a
  stock image backup and a Telink Burning EVK (SWS recovery) on hand.

## Reporting board support

Run `cd gui && npm run doctor`, open a **Keyboard support request** issue (template in
`.github/ISSUE_TEMPLATE/`), and paste the redacted report. Add known boards in
`gui/src/registry.js`; VIA keymap support generalizes by usage page, while the screen tool needs
a `0xFF1C` interface confirmed per board.

## Documentation

- `docs/` — reverse-engineering notes and protocols (`08-screen-protocol.md`,
  `09-roadmap.md`, `10-flash-runbook.md`).
- `TODO.md` — current queue and hardware-verified status.
- `gui/README.md` — app architecture, tabs, CLI tools, and packaging.
- `packaging/aur/` — AUR `-bin` PKGBUILD + `.SRCINFO` wrapping the GitHub Release AppImage.

Keep docs aligned with reality: if a feature is offline-tested but not yet verified on hardware,
say so explicitly.
