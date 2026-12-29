# TODO — deferred build directions

Parking lot for work scoped but not yet started. The committed roadmap lives in
[`docs/09-roadmap.md`](docs/09-roadmap.md); this file is the short "what's next"
queue so nothing gets lost between sessions.

_Last updated: 2026-12-30._

## Next up — screen layouts + gaming (phased, agreed 2026-11-29)

Build order chosen by leverage + dependencies. Phases 1–3 reuse subsystems that
already exist (GSI providers, live lighting push, Now Playing detection,
profiles); Phase 4 is the large build and waits until all binding sources are
finalized so the editor's field picker is complete on day one.

- [x] **Phase 1 — Game-reactive lighting.** ✅ built: pure mapper (`src/game-lighting.js`:
      bomb → red pulse, low-HP → red pulse, team color, in-game default), cs2 `bomb`
      field, in-process runner (`src/game-light-runner.js`), `game-light.js` CLI, and a
      **Game lighting** card in the Lighting tab (game picker, low-HP threshold, per-cue
      toggles, start/stop, live cue readout, one-time GSI setup). Offline-tested
      (`test-game-lighting.js`, `test-game-light-runner.js`). **Unverified on hardware**:
      effect-index mapping + that cues read well in real matches. dota2 low-HP needs
      dota2 to expose health/maxHealth (follow-up); team/bomb are CS2 concepts.
- [x] **Phase 2 — Auto-profile switching.** ✅ built: pure picker (`src/auto-profile.js`,
      game→profile + `default` fallback, de-duped), in-process runner
      (`src/auto-profile-runner.js`, polls `detectNowPlaying`, applies via
      `applyProfile`), main handlers + persisted mapping (`auto-profile.json` in
      userData), and an **Auto-profile** card in the Profiles tab (detect current
      game, map game→profile table, Default row, start/stop, live status). Offline-
      tested (`test-auto-profile.js`, 12). Unverified on hardware (apply over a real
      replug) and with a live running game.
- [x] **Phase 3 — League Live Client Data provider.** ✅ built: `src/providers/league.js`
      polls `https://127.0.0.1:2999/liveclientdata/allgamedata` (self-signed cert,
      no setup). Normalized shape carries health/maxHealth + team so it feeds both
      the screen game-stats widget (`game-screen.js --game league`) and game-reactive
      lighting (low-HP + in-game cues; team colors stay CS-only). Offline-tested
      (`test-league.js`). Unverified on a live client.
- [x] **Phase 4 — Custom screen layout editor.** ✅ built (MVP): pure
      `renderLayout(schema, snapshot)` (`src/layout-canvas.js` — text/time/date/field/
      meter elements, system bindings), live snapshot (`src/layout-snapshot.js`),
      streaming runner (`src/layout-runner.js`, delta-encoded), main handlers + saved
      `layout.json`, and a **Custom layout** card in the Screen-widgets tab (add/edit
      elements via a form, live preview, save, start/stop). Offline-tested
      (`test-layout-canvas.js`, 11). Follow-ups: drag-on-canvas editing, sparkline/
      image/icon elements, and provider-field bindings (cs2/league) once a provider
      is streaming. Caveat: on-device refresh rate still unmeasured.

## More features — built 2026-11-29 (same session, not yet hardware-verified)

- [x] **More game cues** — added CS2 `flashed` + `roundWon`; mapper cues: flashbang
      white-out, round win (green) / loss (dim red). `test-game-lighting.js`.
- [x] **Layer visualizer** — "Color by type" toggle tints keycaps + a legend by
      keycode category (Letters/Mods/Nav/…), KC_NO muted. Pure renderer.
- [x] **Lighting scheduler** — `src/light-schedule.js` + runner: apply a captured
      lighting patch at times of day (overnight wrap). Lighting-tab **Schedule** card.
      `test-light-schedule.js`.
- [x] **MPRIS now-playing widget** — `src/providers/mpris.js` via `playerctl`
      (degrades to a placeholder if absent). New **media** screen widget. `test-mpris.js`.
- [x] **GIF animation + preview** — `src/gif.js` (sharp frame decode) + `src/gif-player.js`
      loop-streams frames; native animated preview in the screen tab. `test-gif.js`.
- [ ] **Partial-region screen updates** — `buildDeltaReports`/`changedChunks` in
      `src/screen.js` are built and offline-tested (`test-screen-delta.js`), but the
      earlier hardware attempt showed a white background with stray pixels, so
      `ScreenStream` was switched back to full frames. Needs protocol work before
      re-enabling.
- [x] **Visual macro recorder** — `src/hid-keymap.js` (browser code → HID) + a
      **Record keys** button that captures presses into down/up/delay steps.
      `test-hid-keymap.js`.

## Recently done

- **Real firmware lighting effect catalog + solid-colour limitation confirmed** — the
  GMK104's VIA JSON defines 19 named modes (0 Off, 1 Wave, 2 Colour cloud, 3 Vortex,
  4 Mix colour, 5 Breathe, 6 Light, 7 Slowly off, … 18 Centre spread). The old UI used
  conventional QMK indices (1 Solid, 2 Breathing), so choosing “Solid color” actually
  sent Wave and seemed dead. `src/lighting.js` now exports `LIGHTING_EFFECTS` +
  `BREATHE_EFFECT = 5` / `STATIC_EFFECT = 6`; the renderer loads it via
  `lighting:effects`, the preview simulators cover all 19 modes, and game lighting
  uses LIGHT_MODE/BREATHE_MODE. `test-lighting.js` asserts the catalog matches
  `ZUOYA-GMK104-USB.json` (ids, labels and channel/value mappings).
  **Stock-app reverse-engineering (2026-12-30):** the bundled Windows "Image Custom
  Tool" (`app.7z` → `DefaultData/default_light.json` + `Skin/lan_en.xml`) lists the
  vendor mode table and confirms **mode 6 = `light_mode_static_text` = “Normal” /
  常亮 (static/solid)**, so a solid-colour mode exists in the firmware family. Its
  config also has `LightInfo.MultiColor` / `AudioLightInfo.7ColorFlags` and per-key
  `LightColorInfo` buffers. **Hardware:** mode 6 with sat 0 is steady white; with
  sat > 0 and any hue it shows a steady multi-colour palette (VIA hue/sat doesn't
  collapse it to one hue). Other modes: 4 (Mix colour) is uniform across keys but
  cycles colours, 5 (Breathe) is a spatial hue gradient, 7/8/17 are key-reactive;
  host-side colour-hold rewrites didn't freeze cycling. So the solid mode is mode 6,
  but selecting a single colour needs the vendor `MultiColor`/per-key colour protocol
  (not exposed by VIA channel 3). UI lists the real VIA names and labels 6
  "Static (Normal)" with this note.
  **VIA extension probes (2026-12-30):** hidden channels/values are not usable:
  reads/writes across channels 0-15 × value ids 0-8 only persist channel 3 values
  1-4; the standard VIA per-key RGB channel (ch 0 value 1, `[index,count,hue,sat]`)
  echoes and returns zeros; dynamic keymap buffer beyond the 960-byte keymap is
  write-ignored; bytes are `[hue,sat]` (raw `[255,0]` → white); sat 128 gives
  pastel multi-colour, not solid; VIA keyboard-value ids are empty. The bundled
  Image Custom Tool is screen-only at runtime (lighting UI files are unused generic
  Skin data, no keyboard profile for 320f:5055), so there is no vendor lighting
  protocol endpoint on this firmware to send `MultiColor`/base-colour. Fixing solid
  colours requires a firmware patch/alternate firmware, not an app change.
- **LED-off button no longer undone by screen streams** — hardware-verified that the
  screen `0x06` METADATA packet makes the firmware re-apply saved lighting (so the
  clock stream turned the LEDs back on after the on-board off button). Follow-up
  frames on an open `0xFF1C` handle render without METADATA (confirmed visually with a
  red→green test). `buildReports(fb, { metadata:false })` + `ScreenStream` now send
  METADATA once per handle session (re-sent only after an error/reopen); verified that
  brightness 0 survives subsequent clock frames. `test-screen-codec.js`.
- **Clock year on screen** — clock widget now shows the year below the date
  (`Wed 30 Dec` / `2026`) in `render.js` `clockSvg`; test in `test-widgets.js`.
- **Live screen clock + widget resume** — starting a widget (e.g. clock) is now
  remembered in `settings.json` (`screenWidget`) and auto-resumed on app launch
  (`main.js` → `resumeScreenWidget`), so the panel no longer freezes on the last
  frame (the "stuck at 00:32" report was the last frame from the stopped 8 s CLI
  test; the panel has no RTC and only updates while frames stream). Stopping the
  widget / starting a GIF or layout clears the memory. Verified by relaunching
  the app: log shows `Resumed screen widget "clock"` and the worker keeps writing
  a full frame every ~5 s.
- **Kanata Phase 4 — live layer on the screen** — `src/providers/kanata-layers.js`
  (pure `parseKanataMessage` + TCP client with auto-reconnect, `DEFAULT_KANATA_PORT
  = 1337`), a new **Kanata layer** screen widget (waiting / connected / layer
  names), and `KanataRunner` now starts kanata with `--port 1337` (`kanataRunArgs`,
  overridable). Offline-tested (`test-kanata-layers.js` incl. a loopback TCP
  server + reconnect). Set `KANATA_PORT` to point the widget at another port.
- **Registry-driven multi-board plumbing** — `detectBoard()` in `src/registry.js`
  picks the connected VIA board and matches `KNOWN_KEYBOARDS`; `main.js` now
  auto-loads the registered definition on launch/hotplug (GMK104 → bundled JSON;
  registry entry with `via` → its JSON), and an unknown VIA board becomes an
  explicit `unsupported` board state with a "run `npm run doctor` / Load
  keyboard…" hint instead of silently showing the GMK104 layout. `board:reset` is
  now **Auto-detect board** (clears the saved override and re-detects). Offline
  tests in `test-board.js`.
- **Distribution prep + visual docs** — Flathub manifest, AppStream metainfo,
  desktop file and icon in `packaging/flathub/` (`desktop-file-validate` +
  `appstreamcli validate` run; one known `cid-rdns-contains-hyphen` warning for
  the existing GitHub-username app ID); Snap Store upload job (`snap-store`, gated
  on `SNAPCRAFT_STORE_CREDENTIALS`) + `packaging/snap/README.md`; README
  screenshots captured from the running app in `docs/screenshots/`.

- **RGB + profiles (A4)** — ✅ built: VIA lighting panel (effect / brightness /
  speed / color on custom channel 3) + save/load profiles. Offline-tested.
  **Read-back verified on hardware (2026-12-30):** effect 1 / brightness 4 /
  speed 2 / hue 0 / sat 255. **Write path verified on hardware (2026-12-30):**
  brightness range 0-4 (writes above 4 read back as 4); speed/hue/sat accept 0-255;
  effect 0-18 accepted, 19+ reads back 1 (fallback). **Flash persistence verified
  on hardware (2026-12-30):** saved brightness 1 / speed 123 survived a replug, then
  restored to brightness 4 / speed 2 and saved again. (`profiles:apply` uses the same
  `saveLighting` call for its lighting half, and keymap writes already persist.)
- **Macros editor** — ✅ built: VIA dynamic-macro codec (`src/macros.js`) + a
  **Macros** tab (text / tap / hold / release / delay steps, byte budget, write +
  reset). Codec offline-tested (`test-macros.js`). **Read path verified on hardware
  (2026-12-30):** firmware answers with 16 slots and a 512-byte buffer. **Write/reset
  tested on hardware (2026-12-30): NOT working on stock V01.11** — `MACRO_SET_BUFFER`
  is acknowledged/echoed but nothing is stored (subsequent reads return `0xFF`, and
  `MACRO_RESET` leaves `0xFF`). A replug resets the buffer to zeros (the `0xFF` state
  is volatile RAM), so macro writes do not persist. No macro keys are bound, so the buffer is inert; the
  read path still reports the 16/512 shape and the UI shows empty slots.
- **Kanata config generator (Phase 1)** — ✅ built: a **Kanata** tab + `src/kanata.js`
  generate a `.kbd` from the physical layout + current keymap (HID→Kanata names,
  aligned `defsrc`/`deflayer base` + scaffold), with edit + save and a
  `kanata`/`/dev/uinput` detector. Generator offline-tested (`test-kanata.js`).
  Follow-ups: Phase 2 process management (start/stop kanata from the app),
  Phase 3 permissions doctor, Phase 4 live layer → screen widget via kanata's TCP port.
- **CS2 screen provider + Now Playing widget** — ✅ built: CS2 live stats via GSI
  (shared `src/providers/gsi-server.js` + `src/providers/cs2.js`, `--game cs2`),
  and a **Now Playing** widget (`src/providers/nowplaying.js`) showing the running
  Steam/Lutris game's **logo** (Steam reliable via `/proc`+`registry.vdf`+local art;
  Lutris best-effort; no web API). Parsers offline-tested (`test-cs2.js`,
  `test-nowplaying.js`). Not yet streamed to real hardware.

## Track B — open ZMK firmware (flashing)

Full analysis in [`docs/05-zmk-porting-plan.md`](docs/05-zmk-porting-plan.md) /
[`docs/03`](docs/03-firmware-and-flashing.md). Verdict: **GO as a project**, the
no-case-opening OTA path is confirmed, and the board scaffold + all row GPIOs +
RGB count are already resolved on paper. Remaining work is hardware + toolchain
gated. **Decide the tradeoffs first: ZMK = USB + BLE only — you lose the 2.4 GHz
dongle and the screen.**

Doable now (desk work, zero risk):

- [x] **OTA preflight probe** — `gui/src/ota.js` + `gui/ota-probe.js` (`npm run
ota-probe`): sends only the read-only YKQ version query to usage page 0xFFEF
      and checks the reply shape; `--info <fw.bin>` parses the GMK104 image header.
      Offline-tested (`test-ota.js`, 8). **Verified on hardware (2026-12-30):**
      reply `05 01 08` with version field `0x00000000` and CRC `0xb85531a2` —
      packetization matches the rainy75 flasher. Found: the GMK104 stock image has
      `KNLT` at 0x08 with a length prefix (upstream parser expects 0x20), noted in
      the runbook.
- [x] **Flash runbook** — [`docs/10-flash-runbook.md`](docs/10-flash-runbook.md):
      pre-flight checklist, fork/build/install/mcumgr DFU/restore steps, and SWS
      recovery notes.

Hardware + toolchain gated (needs the keyboard, a Zephyr build, and acceptance
of the risk):

- [ ] Stand up the rainy75-zmk build workspace; build the `zuoya_gmk104` image.
- [ ] First **diagnostic flash** via stock OTA; confirm the "likely" column GPIOs,
      confirm the ESC/tall-key cells (`RC(0,0)`/`RC(7,13)`), verify the RGB position→index map.
- [ ] Iterate matrix + RGB in ZMK Studio until all keys/LEDs are correct.
- [ ] **Brick insurance:** have a Telink Burning EVK (SWS/PA7 recovery) ready
      before the first write — the only confirmed B91 programmer.

Related:

- [ ] **OpenRGB** — not worthwhile on stock firmware (no per-key channel; a driver
      would only re-expose the global-only ceiling the Lighting tab already has).
      **Note: flashing ZMK does NOT give OpenRGB support.** OpenRGB only drives a
      keyboard via a native vendor protocol or **QMK's** OpenRGB direct-mode
      feature; ZMK implements neither, and the QMK path is closed on this chip
      (no Telink target). ZMK unlocks _per-key RGB on the device_ (configured in
      ZMK / ZMK Studio), but OpenRGB-the-app still won't talk to it without
      net-new work: an OpenRGB-protocol endpoint **inside** the ZMK firmware **+**
      an OpenRGB driver for it (neither exists; also cuts against ZMK's low-power
      BLE model). More tractable alternative if host-side RGB control is the goal:
      give **Keeb Control** its own ZMK RGB control path — we own both ends.

## Queued (picked from the A6 / A3 "Next" lists)

- [x] **More live providers (A6)** — CS2, Now Playing, League Live Client Data,
      MPRIS media, and desktop notifications are all built and offline-tested.
- [x] **GIF animation + preview (A3)** — animated GIF upload to the 240×135 panel
      plus a live preview canvas in the screen tab (`src/gif.js`, `gif-player.js`).
- [ ] **Partial-region screen updates (A6)** — `buildDeltaReports` / `changedChunks`
      exist and pass offline tests (`test-screen-delta.js`), but the earlier on-device
      attempt glitched (white background + stray pixels); `ScreenStream` currently
      sends full frames only. Needs protocol work to find the right partial-write
      framing, then re-test on hardware.

## App features (GUI)

- [x] **Encoder / knob mapping** — **hardware-verified (2026-12-30):** rotation is
      fixed in firmware and sends Consumer **Volume Up** (0xE9, clockwise) / **Volume
      Down** (0xEA, counter-clockwise); remapping cells 5,4/5,6 to F13/F14 did not
      change it (they are placeholders). Press is matrix cell 5,7 and **is**
      remappable (default Mute). The Encoder card now shows rotation as fixed and
      exposes only the Press binding.
- [x] **Auto-detect on launch + hotplug** — launched automatically and polls every
      2 s; the header shows a live wired/2.4G mode badge and capability status.
- [x] **Keycode picker search** — `#picker-search` filters the palette by label/name/code.
- [x] **"Reset keymap to default"** — **Save as baseline** snapshots all layers and
      **Reset to baseline** writes it back with read-back confirmation. (A baseline
      is user-chosen rather than the raw VIA JSON default, so custom stock layouts
      are preserved.)
- [x] **Kanata — Phases 1–4** — generator, Start/Stop with a live log
      (`src/kanata-runner.js`), a permissions/setup doctor in the Kanata tab
      (`kanataPermissionHelp`, copyable uinput/udev commands; `test-kanata.js`),
      and **Phase 4**: the app starts kanata with `--port 1337` and the
      **Kanata layer** screen widget follows layer changes over TCP
      (`src/providers/kanata-layers.js`, `test-kanata-layers.js`).

## Quality & infra

- [x] **Aggregate `npm test` + CI test workflow** — `npm test` runs the unit suite;
      `test.yml` runs lint, format check and tests on push/PR.
- [x] **ESLint + Prettier** — config in `gui/eslint.config.js` and `gui/.prettierrc.json`;
      `npm run lint` / `npm run format:check`.
- [x] **Permissions doctor / udev installer** — `npm run permissions` checks each GMK104 hidraw node
      and prints the exact fix; the open error includes the same fix on Linux (`src/permissions.js`).
      Known issue in [gui/README.md](gui/README.md).

## Distribution & docs (from the roadmap's deferred list)

- [x] **AUR `-bin` PKGBUILD + `.SRCINFO`** — written in `packaging/aur/`
      (`keeb-control-bin`, wraps `v0.1.2` AppImage with sha256, desktop file, icon,
      udev rule; validated with `makepkg --printsrcinfo` and `bash -n`). Remaining
      external step: push to AUR with the owner's account/SSH key.
- [ ] **Flathub submission** — manifest + AppStream metainfo/desktop/icon prepared
      in `packaging/flathub/` (validated locally; node-sources generation documented).
      Remaining external step: open the PR to `flathub/flathub` with the owner's account.
- [ ] **Snap Store** — `snap-store` upload job added to the release workflow
      (manual dispatch, needs `SNAPCRAFT_STORE_CREDENTIALS`) + `packaging/snap/README.md`.
      Remaining external steps: register the name / create the store login secret.
- [x] **README screenshots** — captured from the running app into
      `docs/screenshots/` (device/screen, keymap, lighting, Kanata, widgets) and
      linked from the root README. A demo GIF is still optional.
- [x] **Multi-board registry-driven loading** — auto-detect on launch/hotplug,
      registry `via` definitions, graceful unsupported-board state (`src/registry.js`,
      `src/board.js`, `main.js`; tests in `test-board.js`).
- [x] **`CONTRIBUTING.md`** — dev setup, test/lint/format commands, hardware-test
      rules, board-support and flash-safety pointers.

## Hardware breadth (A5)

- [x] **User-supplied VIA JSON loader** — drop any VIA definition so other boards get
      the keymap editor without a code change (generalizes past the bundled GMK104 JSON).
- [x] **Registry-driven auto-load + unsupported-board state** — connected board is
      detected via `detectBoard()` and its registry definition loaded automatically;
      unknown VIA boards show a clear unsupported state (see Recently done).

## Hardware-gated (needs the keyboard plugged in)

- [x] Confirm a remap **survives a replug** (persisted to flash, not just RAM) — A2.
      ✅ verified 2026-12-30: numpad `0` (6,13) `KP0→KPEnt` survived a replug, then
      restored to `KP0`.
- [x] Run widgets **on device** and measure the real sustainable refresh rate — A6.
      ✅ 2026-12-30: clock widget streamed to the panel for 8 s with no errors;
      `npm run bench-screen` measured 1177 reports/frame: 1.69 s/frame at delay 0
      (0.59 fps max sustained) and 2.82 s/frame at delay 1 (0.35 fps).
- [ ] Run a **game screen** (Dota 2 / CS2 / League) on device during a live game — A6.
- [ ] Per-board **screen** confirmation for non-GMK104 VIA boards — A5.
