// KDE Plasma / freedesktop desktop-notifications widget. Mirrors whatever the
// last notification sent to org.freedesktop.Notifications (KDE Plasma, GNOME,
// Dunst… all speak this) onto the 240x135 panel.
//
// We can't *own* org.freedesktop.Notifications (Plasma already does), so we
// eavesdrop the session bus with `dbus-monitor`, which prints every Notify
// method call. A tiny line-based parser pulls out app/summary/body; the scene
// renders the most recent one for NOTIFY_TTL_MS, then falls back to idle.
//
// Pure pieces (createNotifyParser, parseNotifyText, wrapText, notificationsSvg)
// are unit-tested. ensureMonitor() shells out and is defensive: if dbus-monitor
// is missing the widget just shows a friendly placeholder instead of throwing.
import { spawn } from "node:child_process";
import { text } from "../render.js";
import { SCREEN_WIDTH as W, SCREEN_HEIGHT as H } from "../screen.js";

// How long a notification stays on the panel before the widget goes idle.
export const NOTIFY_TTL_MS = 60_000;

// dbus-monitor match rule: only Notify method calls on the notifications iface.
export const DBUS_MATCH = "interface='org.freedesktop.Notifications',member='Notify'";

// ---------------------------------------------------------------------------
// Pure parsing
// ---------------------------------------------------------------------------
// dbus-monitor prints each message as a header line (`method call …` / `signal
// …`) followed by indented argument lines. For a Notify call the top-level args
// are, in order: app_name(str), replaces_id(uint32), app_icon(str),
// summary(str), body(str), actions(array), hints(array), expire_timeout(int32).
// So the depth-0 strings are [app, app_icon, summary, body]; the trailing
// depth-0 int32 closes the call. Strings nested inside the arrays/dicts (hint
// keys, etc.) sit at depth>0 and are ignored.
//
// Returns a function you feed one line at a time; it calls onNotify({app,
// summary, body}) whenever a Notify call completes.
export function createNotifyParser(onNotify) {
  let active = false;
  let depth = 0;
  let strings = [];
  return function feedLine(line) {
    const raw = String(line);
    if (/^(method call|signal|error)\b/.test(raw)) {
      active = /\bmember=Notify\b/.test(raw);
      depth = 0;
      strings = [];
      return;
    }
    if (!active) return;
    const t = raw.trim();
    if (t.endsWith("array [") || t.endsWith("dict entry(")) {
      depth++;
      return;
    }
    if (t === "]" || t === ")") {
      if (depth > 0) depth--;
      return;
    }
    if (depth !== 0) return;
    const m = t.match(/^string "([\s\S]*)"$/);
    if (m) {
      strings.push(m[1]);
      return;
    }
    if (/^int32\b/.test(t) && strings.length >= 4) {
      const [app, , summary, body] = strings;
      onNotify({ app: app || null, summary: summary || "", body: body || "" });
      active = false;
    }
  };
}

// Convenience wrapper for tests / batch parsing: feed a whole blob, get the list.
export function parseNotifyText(blob) {
  const out = [];
  const feed = createNotifyParser((n) => out.push(n));
  for (const line of String(blob).split("\n")) feed(line);
  return out;
}

// Word-wrap into at most `maxLines` lines of ~`max` chars, hard-breaking long
// words and ellipsizing the overflow. Pure.
export function wrapText(s, max = 20, maxLines = 3) {
  const words = String(s ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!words) return [];
  const lines = [];
  let cur = "";
  const flush = () => {
    if (cur) {
      lines.push(cur);
      cur = "";
    }
  };
  let overflow = false;
  for (let w of words.split(" ")) {
    while (w.length > max) {
      flush();
      if (lines.length >= maxLines) {
        overflow = true;
        break;
      }
      lines.push(w.slice(0, max));
      w = w.slice(max);
    }
    if (overflow) break;
    if (!w) continue;
    const next = cur ? `${cur} ${w}` : w;
    if (next.length > max) {
      flush();
      if (lines.length >= maxLines) {
        overflow = true;
        break;
      }
      cur = w;
    } else {
      cur = next;
    }
  }
  if (!overflow && lines.length < maxLines) flush();
  overflow = overflow || cur.length > 0 || lines.length > maxLines;
  const out = lines.slice(0, maxLines);
  if (overflow && out.length) {
    const i = out.length - 1;
    out[i] = `${out[i].slice(0, Math.max(0, max - 1)).replace(/\s+$/, "")}…`;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
export function notificationsSvg(n) {
  if (!n) {
    return (
      text(W / 2, H / 2 - 6, "No notifications", { size: 16, fill: "#8aa0bd", weight: 700 }) +
      text(W / 2, H / 2 + 14, "waiting for KDE Plasma", { size: 11, fill: "#5a6a82" })
    );
  }
  const app = String(n.app || "Notification")
    .slice(0, 40)
    .toUpperCase();
  const summary = wrapText(n.summary, 24, 2);
  const body = wrapText(n.body, 34, summary.length >= 2 ? 2 : 3);
  let svg = text(W / 2, 18, app, { size: 11, fill: "#5b9dff", weight: 700 });
  svg += `<rect x="18" y="26" width="${W - 36}" height="2" fill="#223047"/>`;
  let y = 50;
  for (const line of summary) {
    svg += text(W / 2, y, line, { size: 16, weight: 700 });
    y += 22;
  }
  y += 4;
  for (const line of body) {
    svg += text(W / 2, y, line, { size: 12, fill: "#b8c4d6" });
    y += 16;
  }
  return svg;
}

// ---------------------------------------------------------------------------
// Live monitor (impure)
// ---------------------------------------------------------------------------
let latest = null; // { app, summary, body, at }
let proc = null;
let buf = "";
let feed = null;

// Start the dbus-monitor eavesdropper once; idempotent. spawnFn is injectable
// for tests. On any failure (dbus-monitor missing, spawn error) it stays null
// and the scene simply renders the idle placeholder.
export function ensureMonitor(spawnFn = spawn) {
  if (proc) return proc;
  feed = createNotifyParser((n) => {
    latest = { ...n, at: Date.now() };
  });
  buf = "";
  let child;
  try {
    child = spawnFn("dbus-monitor", [DBUS_MATCH], { stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null; // dbus-monitor not installed
  }
  if (!child || !child.stdout) return null;
  proc = child;
  proc.stdout.setEncoding?.("utf8");
  proc.stdout.on("data", (chunk) => {
    buf += chunk;
    const nl = buf.lastIndexOf("\n");
    if (nl === -1) return;
    const complete = buf.slice(0, nl);
    buf = buf.slice(nl + 1);
    for (const line of complete.split("\n")) feed(line);
  });
  const drop = () => {
    if (proc === child) proc = null;
  };
  proc.on?.("error", drop);
  proc.on?.("exit", drop);
  return proc;
}

export function stopNotificationMonitor() {
  if (proc) {
    try {
      proc.kill();
    } catch {
      /* already gone */
    }
    proc = null;
  }
  buf = "";
}

// Scene for the widget registry. Pure read of captured state — the monitor is
// started/stopped by the widget's onStart/onStop lifecycle, not by rendering,
// so generating a frame (or a GUI thumbnail) never spawns a process. Renders
// the latest notification until it ages out past NOTIFY_TTL_MS.
export function notificationsScene(now = Date.now()) {
  const cur = latest && now - latest.at <= NOTIFY_TTL_MS ? latest : null;
  return notificationsSvg(cur);
}

// --- test seams ---
export function _resetNotificationsState() {
  latest = null;
  proc = null;
  buf = "";
  feed = null;
}
export function _setLatestNotification(n) {
  latest = n ? { ...n, at: n.at ?? Date.now() } : null;
}
