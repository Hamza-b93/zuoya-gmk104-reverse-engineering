// MPRIS "now playing" widget: the track playing in any MPRIS-aware Linux media
// player (Spotify, browsers, mpv, …), read via `playerctl`. Everything is local.
//
// parsePlayerctl() is pure and unit-tested. detectMpris() shells out to
// playerctl (fast, ~tens of ms) and is defensive: no player, or playerctl not
// installed, just yields a friendly placeholder scene instead of throwing.
import { execFileSync } from "node:child_process";
import { svgFrame, text, escapeXml } from "../render.js";
import { SCREEN_WIDTH as W, SCREEN_HEIGHT as H } from "../screen.js";

// We ask playerctl for tab-separated fields so parsing is trivial and robust to
// spaces in titles. Order: status, artist, title, art URL.
export const PLAYERCTL_FORMAT = "{{status}}\t{{artist}}\t{{title}}\t{{mpris:artUrl}}";

// Parse one playerctl line into a normalized shape, or null if there's no track.
export function parsePlayerctl(raw) {
  const line = String(raw ?? "").trim();
  if (!line || /^no players found/i.test(line)) return null;
  const [status = "", artist = "", title = "", artUrl = ""] = line.split("\t");
  if (!title && !artist) return null;
  return {
    status: status || "Stopped", // Playing | Paused | Stopped
    artist: artist || null,
    title: title || null,
    artUrl: artUrl || null,
  };
}

// Read the current track. Returns:
//  - { status, artist, title, artUrl }   a track is loaded
//  - null                                a player is up but idle / no track
//  - { missing: true }                   playerctl isn't installed
export function detectMpris() {
  try {
    const out = execFileSync("playerctl", ["metadata", "--format", PLAYERCTL_FORMAT], {
      encoding: "utf8",
      timeout: 1500,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return parsePlayerctl(out);
  } catch (e) {
    if (e && e.code === "ENOENT") return { missing: true };
    return null; // no player running, or playerctl errored — treat as idle
  }
}

const STATUS_ICON = { Playing: "▶", Paused: "⏸", Stopped: "■" };

// Wrap a string to at most `max` chars, 2 lines, ellipsizing the overflow.
function fit(s, max) {
  const t = String(s ?? "");
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

// Build the inner SVG for the MPRIS frame from a detection result.
export function mprisSvg(info) {
  if (info && info.missing) {
    return (
      text(W / 2, H / 2 - 6, "No media", { size: 20, weight: 700 }) +
      text(W / 2, H / 2 + 14, "install playerctl", { size: 12, fill: "#8aa0bd" })
    );
  }
  if (!info) {
    return text(W / 2, H / 2, "Nothing playing", { size: 18, fill: "#8aa0bd" });
  }
  const icon = STATUS_ICON[info.status] ?? "";
  const accent = info.status === "Playing" ? "#5b9dff" : "#8aa0bd";
  return (
    text(W / 2, 18, "NOW PLAYING", { size: 11, fill: "#8aa0bd", weight: 700 }) +
    `<text x="${W / 2}" y="60" font-family="sans-serif" font-size="30" fill="${accent}" text-anchor="middle">${escapeXml(icon)}</text>` +
    text(W / 2, 88, fit(info.title ?? "—", 30), { size: 16, weight: 700 }) +
    text(W / 2, 112, fit(info.artist ?? "", 36), { size: 13, fill: "#b8c4d6" })
  );
}

// Scene for the widget registry (sync, like the other widgets).
export function mprisScene() {
  return mprisSvg(detectMpris());
}

export { svgFrame };
