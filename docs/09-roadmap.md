# Project Roadmap — Two Tracks

Taking the GMK104 work from "reverse-engineered" to two concrete deliverables:

- **Track A — a modern Linux GUI** to configure the keyboard + screen **without flashing** (for people
  who want their keyboard fully open-configurable but risk-free, keeping 2.4G/screen/RGB 100% intact).
- **Track B — open on-device firmware** (ZMK/Zephyr-based) that can be safely flashed, with the
  stretch goal of **preserving the 2.4 GHz link**.

Track A is near-term and low-risk; Track B is a longer research project. They're independent — A
ships value regardless of whether B ever lands.

---

## Track A — "ZuoyaControl" (Linux GUI, no flashing)

A desktop app that talks to the **stock firmware** over `hidraw`. Nothing is flashed, so every
hardware feature stays intact. This is the host-side "compatibility layer."

### Features

1. **Key remapping** — read/write the keymap, layers, and macros via the **VIA protocol**
   (usage page `0xFF60`, `/dev/hidrawX` = interface 1). The repo's VIA JSON defines the matrix/layout.
   ✅ **Kanata config generator** added — a **Kanata** tab + `src/kanata.js` turns the physical
   layout + current keymap into a host-side Kanata `.kbd` (aligned `defsrc`/`deflayer base` +
   scaffold; detects the `kanata` binary and `/dev/uinput`). Generator offline-tested
   (`test-kanata.js`); the Kanata tab can also Start/Stop the process with a live log and shows a
   permissions doctor (copyable `uinput`/udev setup commands). ✅ **Phase 4 done:** the app starts
   kanata with `--port 1337` and the **Kanata layer** screen widget follows layer changes over
   kanata's TCP port (`src/providers/kanata-layers.js`, auto-reconnect, offline-tested). This is the
   no-flash path to layers/combos/tap-hold the stock firmware can't do.
2. **Screen upload** — drag-drop an image/GIF, preview at **240×135**, push it using the
   protocol in [08-screen-protocol.md](08-screen-protocol.md) (`0xFF1C`, interface 3). The device write
   path and orientation are verified; image decoding (PNG/JPG/WebP/GIF via `src/image.js`, plus
   animated GIF streaming via `src/gif.js`/`src/gif-player.js`) is implemented.
3. **RGB / lighting** — global effect, brightness, speed, and color over VIA channel 3 (read path
   verified). Per-key/ARGB is **not** exposed: a probe of channels 0–7 found no per-key channel.
4. **Quality-of-life** — auto-detect the device, wired/2.4G mode indicator, save/load profiles,
   AppImage/Flatpak packaging so non-technical users just run it.

### Architecture

```
┌─────────────── GUI (Electron + Tailwind) ───────────────┐
│  keymap editor · screen canvas · RGB panel · profiles   │
└───────────────┬─────────────────────────────────────────┘
                │ IPC
┌───────────────▼── device layer (Node + node-hid) ───────┐
│  hidraw open/enumerate (match usage page in report desc) │
│  VIA protocol codec (0xFF60)   screen codec (0xFF1C)     │
└──────────────────────────────────────────────────────────┘
```

- **VIA codec**: implement the standard VIA HID commands (protocol version, layer count,
  get/set keycode, dynamic keymap, macros, lighting) — these are documented in VIA/QMK and are the
  same commands usevia.app sends. We already have the matrix JSON.
- **Screen codec**: port the already-recovered protocol (RGB565-BE, 64-byte reports, checksum,
  prologue/stream/epilogue). The [decoder](../screen-re/decode_screen.py) is the reference.

### Tech stack — **decided: Electron**

Chosen by the user: Electron + Node (`node-hid`) + Tailwind CSS (see [gui/README.md](../gui/README.md)).
Tauri was the original recommendation here; it was not chosen. GTK4/libadwaita was not pursued.

### Phases

- **A1 — device layer**: ✅ done. Enumerate + open the right hidraw nodes by usage page; VIA
  handshake (protocol version, layer/keymap read). Proves two-way comms.
- **A1.5 — Electron shell**: ✅ done. Window + secure IPC bridge (`main.js`/`preload.cjs`/`renderer/`)
  surfacing detect-device, read-keymap and upload-image. Boots and talks to the device layer.
- **A2 — keymap editor**: ✅ UI built — full board rendered from the VIA KLE layout (`src/layout.js`),
  per-layer, click-to-pick keycode, write via `set_buffer` with read-back confirm. Write path
  **verified on hardware** (single-cell Esc→Z→Esc round trip). **Remap persistence verified on
  hardware (2026-12-30):** a numpad cell write survived a replug (flash-backed, no save step
  needed). ✅ **Macros** added — a **Macros** tab + VIA
  dynamic-macro codec (`src/macros.js`: text / tap / hold / release / delay steps, byte-budget
  guard, offline-tested in `test-macros.js`). **Macro read verified on hardware (2026-12-30):**
  firmware exposes 16 slots and a 512-byte buffer. **Macro write/reset tested on hardware
  (2026-12-30): NOT working on stock V01.11** — `MACRO_SET_BUFFER` is acknowledged but stores
  nothing (reads return `0xFF`; reset leaves `0xFF`). A replug resets the buffer to zeros (the
  `0xFF` state is volatile RAM), so macro writes do not persist. The UI degrades gracefully.
- **A3 — screen tool**: ✅ device write + orientation verified; ✅ image import/decode done
  (`src/image.js`, `upload-image.js` CLI + in-app upload); ✅ GIF animation + preview (`src/gif.js`,
  `src/gif-player.js`, animated preview canvas in the screen tab).
- **A4 — RGB + polish + packaging**: ✅ RGB wired into the UI — a **Lighting** tab with live
  effect/brightness/speed/hue/sat sliders + color-preview swatch over VIA custom channel 3
  (`src/lighting.js`, `set-light.js` CLI), read-back and "Save to keyboard" (persist to flash).
  ✅ **Profiles** built — a **Profiles** tab that snapshots the full keymap (all layers) + lighting
  to portable JSON and re-applies it in one click, with import/export (`src/profiles.js`). Codec +
  capture/apply unit-tested offline (`test-lighting.js`, `test-profiles.js`). ✅ Packaging set up —
  electron-builder (AppImage verified; Snap/Flatpak via CI on a `v*` tag). **Lighting read-back
  verified on hardware (2026-12-30)**: effect 1 / brightness 4 / speed 2 / hue 0 / sat 255.
  **Write path verified on hardware (2026-12-30)**: brightness range 0-4 (higher writes read
  back as 4); speed/hue/sat 0-255; effect 0-18 accepted, 19+ falls back to 1. **Effect catalog
  corrected (2026-12-30):** the firmware's VIA JSON defines 19 named modes (0 Off, 1 Wave,
  5 BREATHE_MODE, 6 LIGHT_MODE, … 18 Centre spread) — earlier UI used conventional QMK indices
  (1 Solid, 2 Breathing), so "Solid color" was actually sending Wave. The UI/game-lighting now use
  the real firmware indices (`LIGHTING_EFFECTS` in `src/lighting.js`, served to the renderer via
  `lighting:effects`, checked against the JSON). **Stock Windows tool RE (2026-12-30):** the
  bundled Image Custom Tool's `DefaultData/default_light.json` + English labels confirm **mode 6 =
  `light_mode_static_text` = “Normal” / 常亮 (static/solid)**, plus `MultiColor`/`7ColorFlags` and
  per-key `LightColorInfo` in its vendor protocol. On hardware mode 6 with sat 0 is steady white;
  with sat > 0 VIA hue/sat yields a steady multi-colour palette instead of one hue. Mix colour (4)
  is uniform but cycles; Breathe (5) is a spatial gradient; 7/8/17 are key-reactive. Selecting a
  single solid colour therefore needs the vendor `MultiColor`/per-key colour path, not VIA
  channel 3. **Follow-up probes (2026-12-30):** hidden VIA channels/value ids (0-15 × 0-8),
  the QMK per-key RGB channel (ch 0 val 1), and writes beyond the 960-byte dynamic buffer all
  no-op/echo; byte order is confirmed `[hue,sat]`; sat 128 is pastel multi-colour. No vendor
  lighting endpoint exists on this firmware (stock Image Custom Tool is screen-only at
  runtime), so a single solid colour is not reachable from the app — it needs a firmware
  patch/alternate firmware.
  **Flash persistence verified on hardware (2026-12-30):** saved brightness 1 / speed 123
  survived a replug, then the original brightness 4 / speed 2 was restored and saved. Profile
  apply uses the same lighting save call, and keymap writes persist automatically.
- **A5 — widen hardware support**: ✅ started. Device registry (`gui/src/registry.js`) + a read-only
  diagnostics dump (`gui/doctor.js`) + a GitHub issue form so owners of other VIA keyboards can
  request support. **Registry-driven loading is wired:** `detectBoard()` on launch/hotplug picks the
  connected board, loads its registered `via` definition, and shows an explicit unsupported-board
  state for unknown VIA devices (`main.js`, `src/board.js`). Keymap generalizes by usage page; the
  screen tool still needs per-board confirmation.
- **A6 — live screen widgets / game integration**: ✅ built. The screen is host-driven, so live
  content = render a frame on data change and stream it (`src/render.js` SVG→RGB888,
  `src/screen-stream.js` keep-open latest-wins pusher). Shipped: **Dota 2** via Game State
  Integration (`src/providers/dota2.js`, `game-screen.js`) and **screen widgets** — clock + system
  monitor + rotation (`src/widgets.js`, `src/widget-runner.js`, `screen-widgets.js` CLI, and a
  **Screen widgets** GUI tab with live previews + start/stop). All offline-verified
  (render→codec→1177-report frames). **On-hardware streaming verified (2026-12-30):** the clock
  widget streamed for 8 s; `npm run bench-screen` measured 1.69 s/frame at delay 0 (0.59 fps max
  sustained) and 2.82 s/frame at delay 1 (0.35 fps). Partial-region (delta) uploads glitched on
  hardware (white background + stray pixels) and stay disabled pending protocol work. ✅ **CS2** added (GSI via a shared `src/providers/gsi-server.js`;
  `src/providers/cs2.js`, offline-tested) — `npm run game -- --game cs2`. ✅ **Now Playing** widget
  (`src/providers/nowplaying.js`) — shows the running **Steam/Lutris game's logo** (Steam via
  `/proc` AppId + `registry.vdf` + local library-cache art; Lutris best-effort; all local, no web
  API). League Live Client Data, MPRIS media, and desktop notifications are also built.
  ✅ **Kanata layer** widget (TCP) added; the active widget is remembered and auto-resumed on app
  launch so the clock keeps ticking (the panel has no RTC), and the clock now shows the year below
  the date. ✅ **LED-button quirk fixed:** METADATA is sent only on the first frame of a stream
  (re-sending it made firmware re-apply saved lighting and turn LEDs back on after the on-board
  LED-off button). Remaining: run a game screen on device during a live game; partial-region
  protocol work.

### Distribution (identity decided: "Keeb Control", `io.github.Hamza-b93.keeb_control`, GPL-3.0)

- **GitHub Releases** — ✅ automated and proven. Tag `v*` → CI builds AppImage (+ best-effort
  Snap/Flatpak) → attaches to a **draft** release for manual publish. `v0.1.1` built all three
  formats successfully (AppImage 147 MB, Snap 127 MB, Flatpak 108 MB) and sits as an unpublished
  draft. (CI needs `libusb-1.0-0-dev` + `libudev-dev` for node-hid's native rebuild.) This is the
  only fully-automatable channel.
- **Store publishing — deferred** (needs the owner's accounts; not automatable from CI alone):
  - **AUR**: `-bin` `PKGBUILD` + `.SRCINFO` are written in `packaging/aur/` (wraps the v0.1.3
    release AppImage with its sha256, desktop file, icon, and udev rule; validated with
    `makepkg --printsrcinfo`). Remaining: push with an AUR account + SSH key.
  - **Flathub**: manifest + AppStream metainfo/desktop/icon are prepared in `packaging/flathub/`
    (validated locally; offline node-sources generation documented). Remaining: generate
    `node-sources.json`, open a PR to `flathub/flathub` and pass maintainer review (Flathub builds
    it, not our CI). App id already Flathub-namespaced.
  - **Snap Store**: `packaging/snap/README.md` + a manual `snap-store` upload job in the release
    workflow (needs `SNAPCRAFT_STORE_CREDENTIALS`). Remaining: register the name and add the secret.
  - Others (COPR, OBS, Debian, AppImageHub) — each its own process; revisit on demand.

---

## Track B — Open on-device firmware (flashing)

Replace the stock firmware with an open, ZMK/Zephyr-based image. (**QMK is permanently out** — it has
no Telink RISC-V port.) ZMK already runs on this exact chip family (`scholzri/rainy75-zmk`), and this
repo has a draft board port in [`../zmk-port/`](../zmk-port/) with the matrix GPIOs confirmed.

### The 2.4 GHz problem — read this first

This is the crux and the biggest risk. The 2.4G link is a **proprietary Acrox RF protocol** spoken
between the keyboard and its specific dongle. There is **no open-source stack** for it. ZMK/Zephyr
gives **BLE + wired**, not this. So:

- **B as "ZMK, accept 2.4G loss"** → achievable (BLE replaces the dongle for wireless).
- **B as "ZMK _and_ keep the 2.4G dongle working"** → requires reverse-engineering the Acrox RF
  register-level protocol on the keyboard **and** matching it on the dongle's firmware. This is a
  separate, open-ended **radio-RE research spike** that may prove infeasible without the dongle's
  firmware/registers. We treat it as a go/no-go investigation, not a committed deliverable.

### Delivery & safety

The vendor OTA uses a **CRC16 integrity check, not a cryptographic signature** (see
[03](03-firmware-and-flashing.md)). So a custom image with the right markers can likely be loaded
**through the existing OTA path — no case-opening — with the stock bootloader kept as a recovery
route.** That is what makes B "safely flashable" rather than a soldering job.

### Phases

- **B1 — ZMK board brings-up**: finish the [board port](../zmk-port/), build, flash via the OTA path on
  a test unit, get basic matrix typing + RGB. (2.4G not yet; BLE/wired only.)
- **B2 — screen driver**: disassemble the stock firmware's display-init (find the panel controller,
  SPI pins, init commands — same method that recovered the matrix GPIOs), then write a **Zephyr
  display driver** for the 240×135 RGB565 panel. We already know its resolution/format.
- **B3 — config coexistence**: expose **ZMK Studio** (and optionally a VIA-compatible endpoint) so
  it's configurable by the same class of tools as stock — ideally by **Track A's GUI** too.
- **B4 — 2.4G research spike**: attempt to RE + reimplement the Acrox RF link. High risk; may end in
  "not feasible, use BLE." Decided on evidence, not hope.

---

## Sequencing & how the tracks meet

1. **Start Track A** — fastest real value, serves the no-flash majority, and forces us to implement a
   clean VIA + screen device layer…
2. …**which Track B reuses**: if ZMK exposes VIA/Studio, the _same GUI_ configures both stock and
   open firmware. The device layer built in A1–A3 is the bridge between the tracks.
3. **Track B proceeds in parallel/after**, gated at B4 on the honest 2.4G answer.

## Risk register

| Item                   | Risk                         | Mitigation                                                                                                                                                                                 |
| ---------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2.4G preservation (B4) | **High** — may be infeasible | Scope as go/no-go spike; ship BLE as the fallback                                                                                                                                          |
| Bricking on flash (B1) | Medium                       | Use CRC-OTA path; keep stock bootloader as recovery; dump stock FW first (done)                                                                                                            |
| Screen driver (B2)     | Medium                       | Resolution/format known; method proven on the matrix GPIOs                                                                                                                                 |
| VIA RGB coverage (A4)  | Resolved                     | Only global effect/brightness/speed/color on channel 3; per-key not exposed                                                                                                                |
| hidraw permissions (A) | Low                          | udev rule renamed from `92-` to `70-zuoya-via.rules` so `73-seat-late.rules` applies `uaccess`; diagnostics in `npm run permissions` and [gui/README.md](../gui/README.md) explain the fix |

## Decision (resolved)

**GUI stack: Electron** (chosen by the user). Tauri was the original recommendation.
