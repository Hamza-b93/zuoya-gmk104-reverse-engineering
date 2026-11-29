# Keyboard status indicators on the screen

Goal: show the **keyboard's own** status — connection type, battery %, and RF
signal strength — on the 180×180 panel, visible across *all* widget screens,
not just a custom layout.

## Why a status bar (not only Custom-layout bindings)

Battery/link are *ambient* — you want them glanceable whatever the screen shows
(clock, now-playing, a notification). A phone shows battery on every screen, not
only on a widget you built. So the primary surface is a slim top **status bar**
composited over every widget, with an opt-in toggle. Exposing the same fields as
Custom-layout bindings is a cheap fast-follow for people who want to design their
own screen, but it is not the main path.

The panel is 180×180, so the bar is a ~16px top strip: connection label, a
battery glyph + %, and signal bars — no room for more.

## The three stats are not equal

| Stat | Source | Status |
|---|---|---|
| **Connection type** (USB vs 2.4G) | USB product ID — `summarizeConnection().mode` (`device.js`) | **Known now**, zero device I/O |
| **Battery %** | Vendor HID report the firmware may or may not expose | **Unknown** until probed |
| **Signal strength** | Same, and less likely to be exposed than battery | **Unknown**, possibly unavailable |

Connection type is derived from identity we already read. Battery and signal need
the keyboard to answer a vendor HID command; whether the GMK104 firmware supports
that is unconfirmed and needs a protocol dump on a connected device. (See the
`verify-device-before-writes` note: the board is often USB-reachable; a status
read is low-risk, but still needs the device present.)

## Phase 1 — status bar, connection type live (this change)

Ships value with **no device-protocol risk**: battery/signal render as
placeholders (`—`) until Phase 2 confirms firmware support.

- `src/providers/keyboard-status.js` — pure `keyboardStatus(summary)` →
  `{ connected, connection, wireless, battery, signal }`, and `statusBarSvg()`
  that draws the 16px strip (null-safe; unknown fields show `—`).
- `src/widgets.js` — `renderWidget` / `widgetPreview` take an optional
  `{ statusBar }` and composite the strip over any widget's scene. Rendering
  stays pure (status is passed in, never read inside the scene).
- `src/widget-runner.js` — optional `statusBar` callback in the constructor;
  each tick overlays the current status if the toggle is on.
- `main.js` — a small `settings.json` store in `userData` + `settings:get` /
  `settings:set` IPC; `currentStatusBar()` reads the live connection and the
  toggle, and feeds the runner and the preview handler.
- `preload.cjs` + renderer — a **Keyboard status bar** checkbox in the Screen
  widgets card; toggling it persists and refreshes the previews.
- `test-keyboard-status.js` — provider, SVG, and the compose path.

## Phase 1.5 — Custom-layout bindings (fast-follow)

Add `connection` (and `battery` / `signal` once Phase 2 lands) to `BINDINGS` and
merge keyboard status into the layout snapshot, so users can also place them as
`field` / `meter` elements in a custom screen.

## Phase 2 — battery & signal over HID (spike, needs the keyboard)

1. Connect the keyboard (USB is fine) and capture what reads battery/signal:
   inspect the Windows "Image Custom Tool" HID traffic, or try known Evision/
   Telink vendor report IDs.
2. If a report answers, add a defensive reader to the device layer and fill the
   `battery` / `signal` fields; if nothing answers, document that the board
   doesn't expose it and leave the placeholders.
