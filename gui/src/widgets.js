// Screen widgets: each renders a 240x135 RGB888 frame from host data, on an
// interval. The screen has no RTC/sensors, so everything is computed on the PC
// and streamed. Pure-ish (data from node:os / sysfs); no device I/O here.
import os from "node:os";
import { readFileSync } from "node:fs";
import { svgFrame, clockSvg, statsSvg, renderSvg, svgToPngDataUrl } from "./render.js";
import { nowPlayingScene } from "./providers/nowplaying.js";
import { mprisScene } from "./providers/mpris.js";
import {
  notificationsScene,
  ensureMonitor,
  stopNotificationMonitor,
} from "./providers/notifications.js";
import { withStatusBar } from "./providers/keyboard-status.js";
import { kanataScene, ensureKanataClient, stopKanataClient } from "./providers/kanata-layers.js";

const pct = (n) => Math.round(n);

// --- CPU usage: delta between two os.cpus() snapshots ---
let prevCpu = sampleCpu();
function sampleCpu() {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    for (const t of Object.values(c.times)) total += t;
    idle += c.times.idle;
  }
  return { idle, total };
}
function cpuPercent() {
  const cur = sampleCpu();
  const dt = cur.total - prevCpu.total;
  const di = cur.idle - prevCpu.idle;
  prevCpu = cur;
  if (dt <= 0) return 0;
  return pct((1 - di / dt) * 100);
}

// --- Optional CPU temperature (Linux thermal zone) ---
function cpuTempC() {
  try {
    const raw = Number(readFileSync("/sys/class/thermal/thermal_zone0/temp", "utf8").trim());
    if (Number.isFinite(raw) && raw > 0) return Math.round(raw / 1000);
  } catch {
    /* not available */
  }
  return null;
}

function fmtUptime(sec) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

// Each widget: { id, name, defaultIntervalMs, scene(now) -> inner SVG, background }.
export const WIDGETS = [
  {
    id: "clock",
    name: "Clock",
    // A full frame takes ~3 s to upload, so refresh slowly and show HH:MM only.
    defaultIntervalMs: 5000,
    background: "#0b0f17",
    scene() {
      const now = new Date();
      const time = now.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      const date = now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
      const year = String(now.getFullYear());
      return clockSvg({ time, date, year });
    },
  },
  {
    id: "sysmon",
    name: "System monitor",
    defaultIntervalMs: 2000,
    background: "#0b0f17",
    scene() {
      const cpu = cpuPercent();
      const memUsed = os.totalmem() - os.freemem();
      const memPct = pct((memUsed / os.totalmem()) * 100);
      const temp = cpuTempC();
      const rows = [
        { label: "CPU", value: `${cpu}%`, pct: cpu },
        { label: "RAM", value: `${(memUsed / 1e9).toFixed(1)} GB`, pct: memPct },
      ];
      if (temp != null) rows.push({ label: "Temp", value: `${temp}°C`, pct: Math.min(100, temp) });
      rows.push({ label: "Up", value: fmtUptime(os.uptime()) });
      return statsSvg({ title: os.hostname().slice(0, 18).toUpperCase(), rows });
    },
  },
  {
    id: "nowplaying",
    name: "Now playing",
    defaultIntervalMs: 3000,
    background: "#0b0f17",
    scene() {
      return nowPlayingScene(); // Steam/Lutris game logo, or "Nothing playing"
    },
  },
  {
    id: "media",
    name: "Now playing (music)",
    defaultIntervalMs: 2000,
    background: "#0b0f17",
    scene() {
      return mprisScene(); // MPRIS track via playerctl, or a placeholder
    },
  },
  {
    id: "notifications",
    name: "Notifications",
    defaultIntervalMs: 1000,
    background: "#0b0f17",
    // The dbus-monitor listener runs only while this widget is on screen.
    onStart() {
      ensureMonitor();
    },
    onStop() {
      stopNotificationMonitor();
    },
    scene() {
      return notificationsScene(); // latest KDE Plasma / freedesktop notification
    },
  },
  {
    id: "kanata",
    name: "Kanata layer",
    defaultIntervalMs: 2000,
    background: "#0b0f17",
    // The TCP listener runs only while this widget is on screen.
    onStart() {
      ensureKanataClient();
    },
    onStop() {
      stopKanataClient();
    },
    scene() {
      return kanataScene(); // active Kanata layer over its TCP port
    },
  },
];

export function getWidget(id) {
  return WIDGETS.find((w) => w.id === id) ?? null;
}

// Build a widget's inner SVG, optionally overlaying the keyboard status bar.
// `statusBar` is a normalized keyboardStatus() object, or null/undefined for no
// bar — passed in by the caller so rendering stays side-effect free.
function widgetInner(w, statusBar) {
  return withStatusBar(w.scene(), statusBar);
}

// Render a widget to a 240x135 RGB888 buffer right now.
export function renderWidget(id, { statusBar } = {}) {
  const w = getWidget(id);
  if (!w) throw new Error(`unknown widget "${id}"`);
  return renderSvg(svgFrame(widgetInner(w, statusBar), { background: w.background }));
}

export function listWidgets() {
  return WIDGETS.map(({ id, name, defaultIntervalMs }) => ({ id, name, defaultIntervalMs }));
}

// A PNG data URL of a widget's current frame, for in-GUI previews.
export function widgetPreview(id, { statusBar } = {}) {
  const w = getWidget(id);
  if (!w) throw new Error(`unknown widget "${id}"`);
  return svgToPngDataUrl(svgFrame(widgetInner(w, statusBar), { background: w.background }));
}
