// User-designed screen layouts: render a layout schema + a data snapshot into
// the inner SVG for a 240x135 screen frame. PURE (schema + data in, SVG out) so
// it's unit-testable; the live data snapshot is gathered separately
// (layoutSnapshot) and the runner streams the result.
//
// Schema: { background, elements: [ element ] }
//   text   { type:"text",  x,y, text, size?, color?, anchor? }
//   time   { type:"time",  x,y, size?, color?, anchor? }        -> snapshot.time
//   date   { type:"date",  x,y, size?, color?, anchor? }        -> snapshot.date
//   field  { type:"field", x,y, binding, prefix?, suffix?, size?, color?, anchor? }
//   meter  { type:"meter", x,y, w,h, binding, color?, label? }  -> a 0-100 bar
//
// Bindings (keys on the snapshot): cpu, mem, temp, uptime (plus any extra the
// caller puts on the snapshot). Unknown bindings render blank, never throw.
import { text, escapeXml } from "./render.js";
import { SCREEN_WIDTH, SCREEN_HEIGHT } from "./screen.js";

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function el(e, snap) {
  const x = num(e.x);
  const y = num(e.y);
  const color = e.color || "#e6ecf5";
  const size = num(e.size, 16);
  const anchor = e.anchor || "middle";
  switch (e.type) {
    case "text":
      return text(x, y, String(e.text ?? ""), { size, fill: color, anchor });
    case "time":
      return text(x, y, String(snap.time ?? ""), { size, fill: color, anchor });
    case "date":
      return text(x, y, String(snap.date ?? ""), { size, fill: color, anchor });
    case "field": {
      const v = snap[e.binding];
      const body = `${e.prefix ?? ""}${v ?? ""}${e.suffix ?? ""}`;
      return text(x, y, body, { size, fill: color, anchor });
    }
    case "meter": {
      const w = num(e.w, 100);
      const h = num(e.h, 14);
      const pct = clamp(num(snap[e.binding]), 0, 100);
      const fillW = Math.round((pct / 100) * w);
      const label = e.label ? escapeXml(e.label) : "";
      return (
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#1b2230"/>` +
        `<rect x="${x}" y="${y}" width="${fillW}" height="${h}" rx="3" fill="${color || "#5b9dff"}"/>` +
        (label ? text(x, y - 4, label, { size: 10, fill: "#8aa0bd", anchor: "start" }) : "") +
        text(x + w, y - 4, `${pct}%`, { size: 10, fill: "#8aa0bd", anchor: "end" })
      );
    }
    default:
      return "";
  }
}

// Render a whole layout to inner SVG (wrap with svgFrame to get a full document).
export function renderLayout(schema, snapshot = {}) {
  const elements = Array.isArray(schema?.elements) ? schema.elements : [];
  return elements.map((e) => el(e, snapshot)).join("");
}

// Clamp an element's geometry into the 240x135 panel (used by the editor).
export function clampElement(e) {
  return { ...e, x: clamp(num(e.x), 0, SCREEN_WIDTH), y: clamp(num(e.y), 0, SCREEN_HEIGHT) };
}

export const ELEMENT_TYPES = ["text", "time", "date", "field", "meter"];
export const BINDINGS = ["cpu", "mem", "temp", "uptime"];

// Pick a non-overlapping Y for a newly added meter. Scans downward from the
// meter's default Y for the first free row, then upward toward the top (so a
// gap left by a deleted meter gets reused). Only when the whole panel is full
// does it stack below the lowest meter — off-panel, but never on top of another.
// NOTE: renderer.js has a mirror of this (it can't import ESM over file://);
// keep the two in sync. `meter` is the new element; `existing` is the current
// element list. Returns the Y to use.
export function placeMeter(existing, meter, { panelH = SCREEN_HEIGHT, gap = 4 } = {}) {
  const h = num(meter.h) || 12;
  const start = num(meter.y);
  const step = h + gap;
  const meters = (Array.isArray(existing) ? existing : []).filter((e) => e.type === "meter");
  const rowsOverlap = (ay, by, bh) => ay < by + bh && by < ay + h;
  const collides = (y) => meters.some((m) => rowsOverlap(y, num(m.y), num(m.h) || h));
  for (let y = start; y + h <= panelH; y += step) if (!collides(y)) return y;
  for (let y = start - step; y >= 0; y -= step) if (!collides(y)) return y;
  if (meters.length) return Math.max(...meters.map((m) => num(m.y) + (num(m.h) || h))) + gap;
  return start;
}
