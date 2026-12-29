// Keyboard status bar: a slim 16px strip drawn over any widget showing the
// keyboard's own connection type, battery, and signal. See
// docs/keyboard-stats-plan.md.
//
// Phase 1: connection type is live (derived from the USB product id via
// device.js summarizeConnection); battery and signal are placeholders ("—")
// until a Phase 2 HID probe confirms the firmware exposes them. Everything here
// is pure — the live summary is passed in — so it is fully unit-tested.
import { text } from "../render.js";
import { SCREEN_WIDTH as W, SCREEN_HEIGHT as H } from "../screen.js";

export const BAR_H = 16;

// Normalize a summarizeConnection() result into the fields the bar renders.
// `summary` shape: { connected, mode: "wired" | "2.4G" | "wired + 2.4G" | null }.
export function keyboardStatus(summary) {
  const s = summary ?? {};
  const mode = s.mode || null;
  const wired = !!mode && mode.includes("wired");
  const wireless = !!mode && mode.includes("2.4G");
  let connection = null;
  if (wired && wireless) connection = "USB+2.4G";
  else if (wired) connection = "USB";
  else if (wireless) connection = "2.4G";
  return {
    connected: !!s.connected,
    connection, // display label, or null when nothing is connected
    wireless, // signal only makes sense on the wireless link
    battery: null, // Phase 2 (vendor HID)
    signal: null, // Phase 2 (vendor HID), 0..100
  };
}

// A small battery glyph (outline + proportional fill) at the given right edge.
function batteryGlyph(status, rightX, midY) {
  const w = 18;
  const h = 9;
  const x = rightX - w;
  const y = midY - h / 2;
  const pct =
    typeof status.battery === "number" ? Math.max(0, Math.min(100, status.battery)) : null;
  const fillW = pct == null ? 0 : Math.round(((w - 2) * pct) / 100);
  const low = pct != null && pct <= 15;
  const fill = low ? "#e5534b" : "#5bd6a0";
  let g = `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" fill="none" stroke="#7d8ba3" stroke-width="1"/>`;
  g += `<rect x="${rightX}" y="${midY - 2.5}" width="2" height="5" rx="1" fill="#7d8ba3"/>`; // nub
  if (fillW > 0)
    g += `<rect x="${x + 1}" y="${y + 1}" width="${fillW}" height="${h - 2}" rx="1" fill="${fill}"/>`;
  const label = pct == null ? "—" : `${pct}%`;
  g += text(x - 4, midY + 3.5, label, { size: 10, fill: "#cdd6e4", anchor: "end" });
  return g;
}

// Four ascending signal bars at the given left edge; dim when unknown.
function signalBars(status, leftX, baseY) {
  const level = typeof status.signal === "number" ? Math.round((status.signal / 100) * 4) : null;
  let g = "";
  for (let i = 0; i < 4; i++) {
    const bx = leftX + i * 4;
    const bh = 3 + i * 2;
    const on = level != null && i < level;
    const fill = level == null ? "#3a4557" : on ? "#5b9dff" : "#2b3b52";
    g += `<rect x="${bx}" y="${baseY - bh}" width="3" height="${bh}" rx="0.5" fill="${fill}"/>`;
  }
  return g;
}

// Inner SVG for the top status strip. Returns "" when there's no status to show
// (the bar is only composed when enabled, but stay null-safe).
export function statusBarSvg(status) {
  if (!status) return "";
  const midY = BAR_H / 2;
  let svg = `<rect x="0" y="0" width="${W}" height="${BAR_H}" fill="#121824"/>`;
  svg += `<rect x="0" y="${BAR_H}" width="${W}" height="1" fill="#223047"/>`;
  // Left: connection label (or OFFLINE when nothing is connected).
  const label = status.connected ? (status.connection ?? "ON") : "OFFLINE";
  const labelFill = status.connected ? "#9fb3d1" : "#6b7688";
  svg += text(7, midY + 3.5, label, { size: 10, fill: labelFill, weight: 700, anchor: "start" });
  // Right: battery glyph + %.
  svg += batteryGlyph(status, W - 6, midY);
  // Signal bars just left of the battery, only on the wireless link.
  if (status.wireless) svg += signalBars(status, W - 58, midY + 4);
  return svg;
}

// Compose: reserve the top strip for the status bar and draw the widget's scene
// below it (shifted and vertically compressed to fit the remaining height, so
// nothing is hidden behind the bar or clipped off the bottom). Pure helper used
// by widgets.js.
export function withStatusBar(innerSvg, status) {
  if (!status) return innerSvg;
  const scale = ((H - BAR_H) / H).toFixed(4);
  const scene = `<g transform="translate(0,${BAR_H}) scale(1,${scale})">${innerSvg}</g>`;
  return scene + statusBarSvg(status);
}
