# Keeb Control (Track A — Linux GUI, no flashing)

**Keeb Control** is an _unofficial, community_ desktop app to configure the ZUOYA GMK104's **keys**
and **color screen** — and, increasingly, other compatible VIA keyboards — from Linux by talking to
the **stock firmware** over `hidraw`. Nothing is flashed, so 2.4G / screen / RGB stay 100% intact.
Not affiliated with or endorsed by ZUOYA. See [`../docs/09-roadmap.md`](../docs/09-roadmap.md) for
how this fits the bigger plan.

- **Package id:** `io.github.Hamza-b93.keeb_control` · **License:** GPL-3.0-or-later
- **Stack:** Electron + Node (`node-hid`, `sharp`). UI is hand-rolled CSS for now (Tailwind build
  step is a planned follow-up).

## Status — device layer verified; Electron shell up

The hardware/device layer is **done and verified on real hardware**. The Electron shell now boots
and surfaces three capabilities (detect device, read keymap, upload image) over a secure IPC bridge.
Run it with `npm start`. Device layer, keymap editor and screen upload are all working and
hardware-verified; `v0.1.1` is packaged (AppImage/Snap/Flatpak) as a draft release. The app is now
registry-driven and supports boards beyond the GMK104 (see "Next" at the bottom).

| Piece                                                                           | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Device discovery by HID usage page (VIA / screen / OTA)                         | ✅ working                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| VIA keymap **read** (`get_buffer` 0x12) → decodes to real keys                  | ✅ verified                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| VIA keymap **write** (`set_buffer` 0x13)                                        | ✅ verified on hardware (read-back confirmed; remap survives a replug)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Layer count (= 4)                                                               | ✅                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Screen upload protocol (240×135 RGB565-BE)                                      | ✅ fully RE'd ([docs/08](../docs/08-screen-protocol.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Screen codec (`src/screen.js`)                                                  | ✅ ported; matches the captured upload offline (`npm run test:screen`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Screen device write (`src/screen-device.js`)                                    | ✅ verified on hardware: four-quadrant test pattern (`node send-test-pattern.js`) shows the correct orientation.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Electron shell (window + secure IPC bridge)                                     | ✅ boots; `main.js` + `preload.cjs` + `renderer/`. `npm start`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| App UI — detect device, screen uploader                                         | ✅ cards wired to the device layer over IPC. Screen uploader has drag-and-drop + a 240×135 live preview (fit toggle) + push.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Image → screen CLI + decoder (`src/image.js`, `upload-image.js`)                | ✅ `npm run upload -- photo.png`; offline test `npm run test:image`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Keymap-grid editor UI (read → click → `set_buffer` write-back)                  | ✅ built: full board from the VIA JSON, per-layer, keycode picker, write with read-back confirm. Write path **verified on hardware** (`0,0` Esc→Z→Esc round trip, read-back confirmed).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Headless write check (`write-key.js`)                                           | ✅ `npm run write-key -- <layer> <row> <col> [code]` — read a cell, or write + confirm, no GUI.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Macros editor (`src/macros.js`)                                                 | ✅ **Macros** tab: VIA dynamic macros as text / tap / hold / release / delay steps, with a byte-budget guard, write + reset-all. Codec tested offline (`npm run test:macros`). **Read verified on hardware** (16 slots, 512-byte buffer); **write/reset do NOT work on stock V01.11** — SET is acknowledged but reads back `0xFF`, and reset leaves `0xFF`; a replug resets it to zeros, so writes do not persist (falls back to "no macro support" if the commands don't answer).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| KLE layout parser (`src/layout.js`)                                             | ✅ parses the VIA definition; offline test `npm run test:layout`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Diagnostics dump (`doctor.js`) + keyboard registry (`src/registry.js`)          | ✅ `npm run doctor` writes a redacted report for issue-based board support.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| RGB lighting (`src/lighting.js`, `set-light.js`)                                | ✅ **Lighting** tab + CLI: effect/brightness/speed/hue/sat over VIA custom channel 3, live sliders, read-back + save-to-flash. The dropdown uses the keyboard's real 19-mode VIA menu (0 Off, 1 Wave, 4 Mix colour, 5 Breathe, 6 Static … 18 Centre spread) — **not** conventional QMK 1=Solid/2=Breathing. The stock Windows tool's `default_light.json` confirms mode 6 is `light_mode_static_text` (“Normal” / 常亮 = static), so the solid-colour mode exists; however it also has `MultiColor`/`7ColorFlags` + per-key `LightColorInfo` in its vendor protocol, and via VIA hue/sat mode 6 shows a steady multi-colour palette (all white at sat 0) rather than one hue. Mix colour (4) is uniform across keys but cycles colours; Breathe (5) is a spatial gradient. Codec + catalog tested offline (`test-lighting.js` checks the list against `ZUOYA-GMK104-USB.json`). **Read-back verified on hardware**; **writes verified on hardware** (brightness 0-4; effect 0-18, 19+ falls back to 1; speed/hue/sat 0-255); flash persistence **verified**. |
| Profiles (`src/profiles.js`)                                                    | ✅ **Profiles** tab: snapshot the full keymap (all layers) + lighting to portable JSON, re-apply in one click, import/export. Capture/apply tested offline (`npm run test:profiles`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Kanata config generator + live layers (`src/kanata.js`)                         | ✅ **Kanata** tab: generate a `.kbd` from the physical layout + current keymap (HID → Kanata names, aligned `defsrc`/`deflayer base` + scaffold), edit, and save. Detects the `kanata` binary + `/dev/uinput` access. Generator tested offline (`npm run test:kanata`). Start/stop with a live log (`src/kanata-runner.js`, started with `--port 1337`), a permissions/setup doctor, and **Phase 4**: the **Kanata layer** screen widget follows layer changes over kanata's TCP port (`src/providers/kanata-layers.js`, `test-kanata-layers.js`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Packaging (AppImage / Snap / Flatpak)                                           | ✅ electron-builder config + CI release workflow. AppImage build verified; Snap/Flatpak via CI.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Live game stats on the screen (Dota 2 · CS2)                                    | ✅ pipeline built + offline-verified (GSI listen → parse → render → codec frame) for both games via a shared GSI server. Device streaming not yet run on hardware. `npm run game -- --game cs2`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Now playing widget (Steam / Lutris logo)                                        | ✅ detects the running game and shows its **logo** (`src/providers/nowplaying.js`); Steam via `/proc` + `registry.vdf` + local library-cache art, Lutris best-effort. All local, no web API. Parsers tested offline (`npm run test:nowplaying`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Screen widgets (clock, sysmon, now playing, media, notifications, Kanata layer) | ✅ GUI tab + `npm run widgets`; live previews, start/stop/rotate, plus custom layout + GIF streaming. Streams host data to the panel; the active widget is remembered and **auto-resumed on app launch** (so the clock keeps ticking). Clock shows time, date **and year**. Streams send the screen METADATA packet only once so updates no longer re-enable the RGB LEDs after the on-board LED-off button. Streaming + refresh measured on hardware; partial-region deltas stay disabled.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Styling: hand-rolled CSS for now; Tailwind build step                           | ⬜ not wired (CSS in `renderer/style.css`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| udev rule (`linux/70-zuoya-via.rules`)                                          | ✅ renamed from `92-` so it runs before systemd's `73-seat-late.rules` (the old filename meant `TAG+="uaccess"` was never applied). Run `npm run permissions` to check access and print the exact install/cleanup commands; the app's open error includes the same fix on Linux. Reinstall the rule and remove the old `/etc/udev/rules.d/92-zuoya-via.rules`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

## What's here

```
gui/
├── main.js           # Electron main: owns all device I/O, exposes typed IPC handlers
├── preload.cjs       # contextBridge: exposes window.zuoya to the renderer (no raw ipc/Node)
├── renderer/         # UI: index.html + style.css + renderer.js (talks only to window.zuoya)
├── src/
│   ├── device.js     # enumerate GMK104 hidraw interfaces, open by usage page
│   ├── via.js        # VIA codec: protocol version, layer count, get/set keymap + macro buffer
│   ├── macros.js     # VIA dynamic-macro codec (byte format <-> editable step list)
│   ├── kanata.js     # generate a Kanata .kbd config from layout + keymap (host-side remap)
│   ├── lighting.js   # VIA custom-channel RGB codec (effect/brightness/speed/color)
│   ├── profiles.js   # capture/apply a keymap + lighting snapshot (portable JSON)
│   ├── keycodes.js   # keycode <-> label map + grouped picker palette
│   ├── layout.js     # parse the VIA KLE layout -> positioned keys + matrix; keymap offsets
│   ├── registry.js   # known-keyboard registry (VID/PID + usage pages); generalization seed
│   ├── screen.js     # screen codec: RGB888 -> RGB565-BE reports (offline, no I/O)
│   ├── screen-device.js # write screen reports to the 0xFF1C node (one-shot)
│   ├── screen-stream.js # stream frames for live content (keeps handle open, latest-wins)
│   ├── render.js     # compose a 240x135 RGB888 frame from a scene (SVG -> sharp)
│   ├── image.js      # decode any image file -> 240x135 RGB888 (sharp)
│   ├── widgets.js    # screen widgets (clock, system monitor): render host data to a frame
│   ├── widget-runner.js # drive widgets onto the panel (interval + rotation) via ScreenStream
│   └── providers/
│       ├── gsi-server.js  # shared Game State Integration HTTP endpoint
│       ├── dota2.js       # Dota 2 GSI parser (+ config generator)
│       ├── cs2.js         # Counter-Strike 2 GSI parser (+ config generator)
│       └── nowplaying.js  # detect the running Steam/Lutris game, render its logo
├── game-screen.js    # CLI: live game stats on the screen (npm run game) — Dota 2 + CS2
├── screen-widgets.js # CLI: run a screen widget / rotation (npm run widgets)
├── doctor.js         # read-only diagnostic dump of HID keyboards (npm run doctor)
├── ota-probe.js      # read-only YKQ OTA version probe + firmware header check (npm run ota-probe)
├── upload-image.js   # CLI: upload an image file to the screen (npm run upload)
├── write-key.js      # CLI: read/write one keymap cell with read-back (npm run write-key)
├── set-light.js      # CLI: read/set RGB lighting + save to flash (npm run set-light)
├── build/icon.png    # app icon for electron-builder
├── test-handshake.js # proves comms + reads back real keys from the keyboard
├── test-*.js         # offline tests (npm run test:screen / test:image / test:layout)
├── send-test-pattern.js # four-quadrant orientation test on the device
└── package.json      # scripts + electron-builder config
```

## Run the app

```bash
cd gui
npm install
npm start        # launches the Electron window
```

Seven tabs:

- **Device & Screen** — **Detect** (lists the hidraw interfaces by usage page) and a **Screen**
  uploader: drag an image onto the card (or **Choose image…**), see a 240×135 preview of exactly
  what the panel will show (updates live with the **Fit** toggle: cover/crop or contain/letterbox),
  then **Push to screen**.
- **Keymap** — renders the full board from the VIA JSON, one layer at a time. **Read from keyboard**
  pulls every layer's keycodes; click a key, pick a new keycode, and it's written over VIA
  (`set_buffer`) and read back to confirm.
- **Macros** — VIA dynamic macros. **Read from keyboard** loads the macro slots; build each one as a
  sequence of steps (type literal **Text**, **Tap** / **Hold** / **Release** a key, or wait a
  **Delay** in ms), watch the byte budget, then **Write to keyboard**. **Reset all** clears them.
  An overview shows how many slots are in use, what each macro does, and which keys/layers are
  bound to it (via the VIA macro keycodes M0–M31, also assignable in the keymap picker).
  (If the stock firmware doesn't implement the macro commands, the tab says so.)
- **Kanata** — generate a [Kanata](https://github.com/jtroo/kanata) `.kbd` config from your physical
  layout + current keymap (an aligned `defsrc`/`deflayer base` plus scaffolding for layers, combos
  and tap-hold). **Detect** reports whether the `kanata` binary and `/dev/uinput` access are present.
  Edit the config, then **Start** to run it (the app writes it to its data folder and runs
  `kanata --cfg`), watch the live log, and **Stop** to end it. **Save .kbd…** still exports a copy to
  run yourself. This is host-side remapping — no flashing, works wired or 2.4G, X11 or Wayland.
- **Lighting** — global RGB over VIA custom channel 3: live sliders for effect, brightness, speed,
  hue and saturation (with a color-preview swatch). The effect dropdown is the firmware's own 19-mode
  menu (Off, Wave, Colour cloud, Vortex, Mix colour, Breathe, Light, Slowly off, Stone, Laser,
  Starry, Flowers open, Traverse, Wave bar, Meteor, Rain, Scan, Trigger colour, Centre spread).
  **Static (Normal / 6)** is the board's static/solid mode, but its single-colour RGB palette is part
  of the vendor protocol (stock app `MultiColor`/per-key colours) and isn't exposed over VIA; via
  VIA hue/sat it renders multi-colour (white at sat 0). Mix colour (4) is uniform across keys but
  cycles colours; Breathe (5) is a spatial gradient. **Read from keyboard** loads the current
  values; changes apply live; **Save to keyboard** persists them to flash. Also headless via
  `npm run set-light`.
- **Profiles** — snapshot the whole keymap (every layer) plus lighting into a named profile, then
  **Apply** it in one click to switch setups. Import/export profiles as portable JSON.
- **Backup / restore** — **Back up all** writes every saved profile plus a snapshot of the connected
  keyboard to one JSON file (`src/backup.js`). **Restore backup** adds those profiles to the library
  and never writes to the keyboard; use **Apply** to do that.
- **Reset keymap to baseline** — the VIA JSON has no default keycodes, so the reset target is a
  baseline you save with **Save as baseline** from a known-good keymap (`src/keymap-baseline.js`).
  Reset asks for confirmation, writes all layers, and reads them back to check.
- **Auto-detect board** — the connected keyboard is detected on launch and hotplug via
  `src/registry.js` (`detectBoard`). The GMK104 loads the bundled definition; other boards in the
  registry load their `via` definition; unknown VIA boards show an explicit **unsupported** state
  (`npm run doctor` / Load keyboard…). **Load keyboard…** loads any VIA definition JSON
  (`src/board.js`), saved to userData and used on the next start; it sets the VID/PID and the keymap
  layout. Only the keymap editor works for non-GMK boards — screen, OTA, lighting, and widgets are
  hidden. **Auto-detect board** clears the saved override and re-detects.
- **Screen widgets** — live content for the panel: clock, system monitor (CPU/RAM/temp/uptime),
  now playing, media (MPRIS), notifications, **Kanata layer**, a rotate-all mode, custom layouts and
  GIFs. Each tile shows a live preview; **Start** streams it to the screen until you **Stop**. The
  active widget is remembered and **auto-resumed on launch** (the panel has no RTC, so it only ticks
  while the app streams frames). Same widgets are available headless via `npm run widgets`.

Each action calls the same verified device layer the CLIs use, over the `preload.cjs` bridge. It needs
the same hidraw access as the probe below (udev rule or the `chgrp` fallback).

## Run the handshake probe

```bash
cd gui
npm install
# grant access to the VIA + screen interfaces (fallback if the udev ACL isn't applied; resets on replug):
#   find them: ls -l /dev/hidraw*   (VIA=0xFF60, SCREEN=0xFF1C; node numbers vary)
sudo chgrp wheel /dev/hidraw2 /dev/hidraw4 && sudo chmod 0660 /dev/hidraw2 /dev/hidraw4
node test-handshake.js
```

Expected output ends with the real top row decoded from the device:

```
layer 0, keys 0-13:
  Esc  F1  F2  F3  F4  F5  F6  F7  F8  F9  F10  F11  F12  PrtSc
  ✅ Two-way VIA comms confirmed; keymap is readable via the buffer protocol.
```

The hidraw node numbers change across replugs; the code finds the right interface **by usage page**,
not by node number, so only the access targets need updating (the udev rule should remove even that once its ACL applies).

## Test the screen upload

```bash
npm run test:screen         # offline codec test against the captured Windows-tool upload
npm run test:image          # offline image-decoder test (decode -> 240x135 RGB888)
node send-test-pattern.js   # sends a four-quadrant pattern to the keyboard screen
```

## Upload an image to the screen

```bash
npm run upload -- path/to/photo.png          # or: node upload-image.js photo.png
node upload-image.js photo.jpg --fit contain --bg '#101010'
```

Any format sharp reads (PNG/JPG/WebP/GIF/…) is decoded, resized to 240×135 and uploaded.
`--fit contain` (default) fits the whole image and letterboxes with `--bg`; `--fit cover` fills the frame and crops. Contain was verified on hardware, showing the full frame centred with black side bars. Animated GIFs stream frame-by-frame via the GIF player (`src/gif-player.js`, **Play GIF** in the screen tab); `upload-image.js` uploads the first frame. Close the
Windows tool / Wine first — it holds the hidraw handle.

## Live content on the screen

The screen is a dumb 240×135 panel — it shows whatever frame the host pushes. "Dynamic" content
means the app renders a fresh frame when the data changes and streams it. A full frame is ~1177 HID
reports (~1 report/ms over USB), so expect ~1–1.5 s per frame: ideal for slow-changing data like a
clock, a scoreboard, or a system monitor — not for video.

### Widgets (clock / system monitor)

```bash
npm run widgets            # list widgets
npm run widgets clock      # stream the clock
npm run widgets sysmon     # CPU / RAM / temp / uptime
npm run widgets nowplaying # the game you're playing, as its logo
npm run widgets rotate     # cycle through all widgets
npm run widgets kanata     # active Kanata layer (needs kanata running with --port 1337)
```

Or use the **Screen widgets** tab in the app (live previews + start/stop). Widgets live in
`src/widgets.js`; `src/widget-runner.js` drives them onto the panel. A new widget is just another
entry that returns a 240×135 scene. While a widget is running its id is saved in `settings.json`
(`screenWidget`) and the app resumes it on launch; stopping it (or starting a GIF/layout) clears
that. The **Kanata layer** widget connects to `127.0.0.1:1337` (override with `KANATA_PORT`) —
the app's **Start** button runs kanata with `--port 1337`; a manual run needs
`kanata --cfg your.kbd --port 1337`.

**Now playing** (`src/providers/nowplaying.js`) detects the running game and shows its **logo**
instead of its name. **Steam** is reliable — it finds the running app from `/proc` (the `AppId=`
on Steam's launch wrapper, so Proton games count too) with a `registry.vdf` fallback, reads the
name from the app manifest, and pulls the logo from Steam's own local library cache
(`logo.png` → `header.jpg` fallback). **Lutris** is best-effort (matches a running process to a
Lutris game config + cover art). Everything is local — no Steam Web API, no account data leaves the
machine. Nothing running → "Nothing playing".

### Game stats (Dota 2 · CS2)

Valve's Game State Integration (GSI): the game POSTs live match state to a local HTTP endpoint we
run, and we render K/D/A (+ context) to the screen.

```bash
npm run game -- --game cs2 --print-config   # print the GSI config + where to put it (no device)
# ...save that file (CS2 needs no launch option; Dota 2 needs -gamestateintegration)...
npm run game -- --game cs2                   # listen + stream to the screen
npm run game                                 # defaults to dota2 (port 3200; cs2 is 3201)
```

Pieces: `src/providers/gsi-server.js` (shared HTTP endpoint), `src/providers/dota2.js` and
`src/providers/cs2.js` (defensive per-game parsers), `src/render.js` (scene → SVG → 240×135 RGB888
via sharp), `src/screen-stream.js` (keeps the `0xFF1C` handle open, newest frame wins). Offline
tests in `test-game.js` / `test-cs2.js`. Adding another game = a new provider that emits the same
normalized shape (League has the Live Client Data API next).

## Packaging (AppImage / Snap / Flatpak)

electron-builder config lives in `package.json` (`build`). Targets: AppImage (reliable),
Snap and Flatpak.

```bash
npm run pack        # unpacked app dir (fast smoke test)
npm run dist        # AppImage
npm run dist:all    # AppImage + Snap + Flatpak (needs snapcraft + flatpak-builder installed)
```

- **v0.1.1 built successfully in CI** — AppImage (147 MB), Snap (127 MB) _and_ Flatpak (108 MB) all
  produced and attached to a **draft** GitHub Release (unpublished as of writing; smoke-test the
  AppImage on a clean machine before publishing).
- **Releases via CI:** `.github/workflows/release.yml` builds AppImage (+ best-effort Snap/Flatpak)
  on a `v*` tag and attaches them to a **draft** release — stays private until you click _Publish_.
  CI installs `libusb-1.0-0-dev` + `libudev-dev` first, which node-hid's native rebuild needs.
- **Store publishing (Snap Store / Flathub / AUR) needs the owner's account.** Each needs the
  owner's account/PR; none can be fully automated from CI alone. The AUR `-bin` PKGBUILD +
  `.SRCINFO` are ready in `../packaging/aur/` and wrap the v0.1.3 release AppImage; the Flathub
  manifest + AppStream metainfo/desktop/icon are in `../packaging/flathub/` (validated locally;
  `node-sources.json` generation for the Flathub build is documented there); the Snap Store login
  steps are in `../packaging/snap/README.md` and the release workflow has a manual `snap-store`
  upload job gated on the `SNAPCRAFT_STORE_CREDENTIALS` secret. Build artifacts are already
  produced — see the roadmap's distribution notes.
- **Path with spaces:** `node-hid` and `sharp` are N-API prebuilds and `build.npmRebuild` is
  `false` in `package.json`, so `npm run dist` works even when the checkout path contains spaces
  (e.g. `ZUOYA GMK104`). A from-source node-gyp rebuild would still reject spaces — use a
  space-free copy only if you need to compile natives yourself.

## Support another keyboard

The device layer matches interfaces by **HID usage page**, not by a hardcoded GMK104 id, so other
VIA keyboards (usage page `0xFF60`) can often be driven with no code change. To add one:

1. Run the read-only diagnostic and share the result:
   ```bash
   npm run doctor        # writes zuoya-doctor-report.md — no serials, no personal data
   ```
2. Open a **Keyboard support request** issue (template in `.github/ISSUE_TEMPLATE/`) and paste the
   dump. It shows every interface, which ones are VIA/OTA/screen, and the HID report descriptors.
3. Add the board to `src/registry.js` (`KNOWN_KEYBOARDS`). If you have a VIA definition JSON for
   it, copy it to the repo root and point the entry's `via` field at the file (see the GMK104
   entry). The GUI auto-detects the connected board on launch/hotplug, loads its registered
   definition, and shows a clear **unsupported** state (with the `doctor` / **Load keyboard…**
   hint) when an unknown VIA board is plugged in. Keymap works for any VIA board; the **screen**
   tool additionally needs a `0xFF1C` interface that speaks the GMK104 upload protocol, which has
   to be confirmed per board (that's what the dump is for).

## Notes / gotchas (learned during bring-up)

- This firmware **emulates** VIA. The single-key `get_keycode` (0x04) returns a **non-standard**
  frame and must not be used. The **bulk buffer** commands (`get_buffer` 0x12 / `set_buffer` 0x13)
  are fully standard and are the correct path — same as usevia.app.
- Reported VIA protocol version is `0xFF` (a quirk of the emulation); not a problem for buffer I/O.
- Closing the Windows "Image Custom Tool" (or any Wine HID holder) is required before this can open
  the interfaces — only one process can hold a hidraw node.
- Keymap buffer size = `layers × rows × cols × 2` bytes; read/written in 28-byte chunks.
- **Encoder (hardware-verified on V01.11):** knob rotation always sends Consumer Volume Up
  (0xE9, CW) / Volume Down (0xEA, CCW) — remapping matrix cells 5,4/5,6 has no effect. Press is
  cell 5,7 and is remappable (default Mute).

## Next (when we resume)

1. ✅ _Done (2026-12-30):_ **multi-board plumbing** — registry-driven auto-detect on launch/hotplug,
   registered `via` definitions, and an explicit unsupported-board state (`src/registry.js`,
   `src/board.js`, `main.js`). ✅ _Done:_ **Kanata Phase 4** live layer widget over TCP.
2. ✅ _Done:_ a remap **survives a replug** (persists to flash, no save step) — verified
   2026-12-30 via `npm run write-key` (numpad `0` KP0→KPEnt persisted, then restored).
3. ✅ _Done:_ screen uploader UX (drag-and-drop + 240×135 live preview + push), live widgets with
   auto-resume, plus GIF/layout streaming. Possible follow-ups: paste-from-clipboard and recent
   images.
4. Swap the hand-rolled `renderer/style.css` for a real Tailwind build step (declared stack).
5. ✅ _Fixed:_ udev access — renamed the rule from `92-` to `70-zuoya-via.rules` so systemd's `73-seat-late.rules` applies `TAG+="uaccess"`; `npm run permissions` diagnoses the old filename and prints install/cleanup commands.
6. RGB control via VIA channel 3 only (brightness, effect, speed, global color). A probe of channels 0–7 and value IDs 1–5 found no per-key channel, so per-key/ARGB editing is out of scope.
7. Custom-layout partial-region delta updates need protocol work (GIF animation streaming is done
   via `src/gif-player.js`).
8. Store listings (AUR / Flathub / Snap Store) — files/CI hooks are prepared; publishing needs the
   owner's accounts and a Flathub PR.

The picker now covers letters/numbers/function/modifiers/nav/punctuation plus Media, System & Web,
Edit-actions and Layers, and has a raw-keycode box for any 16-bit VIA code. Media/system labels use
the classic QMK keycode values; the write read-back will reveal any the firmware maps differently.
