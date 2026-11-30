// Offline tests for the keyboard status bar: normalization of the connection
// summary, the SVG strip, and composition. All pure. See
// docs/keyboard-stats-plan.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  keyboardStatus,
  statusBarSvg,
  withStatusBar,
  BAR_H,
} from "./src/providers/keyboard-status.js";

test("keyboardStatus: wired → USB, not wireless", () => {
  const s = keyboardStatus({ connected: true, mode: "wired" });
  assert.equal(s.connection, "USB");
  assert.equal(s.wireless, false);
  assert.equal(s.connected, true);
});

test("keyboardStatus: 2.4G → wireless", () => {
  const s = keyboardStatus({ connected: true, mode: "2.4G" });
  assert.equal(s.connection, "2.4G");
  assert.equal(s.wireless, true);
});

test("keyboardStatus: both interfaces present", () => {
  const s = keyboardStatus({ connected: true, mode: "wired + 2.4G" });
  assert.equal(s.connection, "USB+2.4G");
  assert.equal(s.wireless, true);
});

test("keyboardStatus: nothing connected", () => {
  const s = keyboardStatus({ connected: false, mode: null });
  assert.equal(s.connected, false);
  assert.equal(s.connection, null);
});

test("keyboardStatus: battery and signal are Phase-2 placeholders (null)", () => {
  const s = keyboardStatus({ connected: true, mode: "2.4G" });
  assert.equal(s.battery, null);
  assert.equal(s.signal, null);
});

test("keyboardStatus: tolerates an undefined summary", () => {
  const s = keyboardStatus(undefined);
  assert.equal(s.connected, false);
  assert.equal(s.connection, null);
});

test("statusBarSvg: null status renders nothing", () => {
  assert.equal(statusBarSvg(null), "");
});

test("statusBarSvg: shows the connection label and a battery placeholder", () => {
  const svg = statusBarSvg(keyboardStatus({ connected: true, mode: "wired" }));
  assert.match(svg, /USB/);
  assert.match(svg, /—/); // battery unknown placeholder
  assert.match(svg, /<rect/); // the bar background / glyph
});

test("statusBarSvg: OFFLINE when disconnected", () => {
  const svg = statusBarSvg(keyboardStatus({ connected: false, mode: null }));
  assert.match(svg, /OFFLINE/);
});

test("statusBarSvg: a known battery % is rendered with its number", () => {
  const status = { ...keyboardStatus({ connected: true, mode: "2.4G" }), battery: 42 };
  const svg = statusBarSvg(status);
  assert.match(svg, /42%/);
});

test("statusBarSvg: signal bars only on the wireless link", () => {
  const wireless = statusBarSvg(keyboardStatus({ connected: true, mode: "2.4G" }));
  const wired = statusBarSvg(keyboardStatus({ connected: true, mode: "wired" }));
  // Wireless draws 4 signal bars (extra rects); wired draws fewer.
  const rects = (s) => (s.match(/<rect/g) || []).length;
  assert.ok(rects(wireless) > rects(wired), "wireless bar has more rects (signal bars)");
});

test("withStatusBar: null leaves the inner SVG untouched", () => {
  assert.equal(withStatusBar("<text>hi</text>", null), "<text>hi</text>");
});

test("withStatusBar: composes the bar on top of the scene", () => {
  const status = keyboardStatus({ connected: true, mode: "wired" });
  const out = withStatusBar("<text>scene</text>", status);
  assert.match(out, /<text>scene<\/text>/); // scene kept
  assert.match(out, /USB/); // bar added
  assert.ok(out.indexOf("scene") < out.indexOf("USB"), "bar is drawn last (on top)");
});

test("BAR_H is a sane strip height for a 240x135 panel", () => {
  assert.ok(BAR_H > 0 && BAR_H <= 24);
});
