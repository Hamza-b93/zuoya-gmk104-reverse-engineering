// Offline tests for the MPRIS now-playing widget. The parser is pure; the SVG
// builder is checked for the key states. No playerctl, no D-Bus.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePlayerctl, mprisSvg } from "./src/providers/mpris.js";
import { listWidgets } from "./src/widgets.js";

test("parsePlayerctl reads tab-separated fields", () => {
  const r = parsePlayerctl("Playing\tDaft Punk\tHarder Better\tfile:///art.png");
  assert.deepEqual(r, {
    status: "Playing",
    artist: "Daft Punk",
    title: "Harder Better",
    artUrl: "file:///art.png",
  });
});

test("titles with spaces/tabs-in-fields survive", () => {
  const r = parsePlayerctl("Paused\tThe Artist\tA Long Song Title\t");
  assert.equal(r.title, "A Long Song Title");
  assert.equal(r.status, "Paused");
  assert.equal(r.artUrl, null);
});

test("no player / empty → null", () => {
  assert.equal(parsePlayerctl("No players found"), null);
  assert.equal(parsePlayerctl(""), null);
  assert.equal(parsePlayerctl("Stopped\t\t\t"), null);
});

test("mprisSvg handles track, idle, and missing-playerctl states", () => {
  const track = mprisSvg({ status: "Playing", artist: "A", title: "B", artUrl: null });
  assert.match(track, /NOW PLAYING/);
  assert.match(track, />B</); // title rendered
  assert.match(mprisSvg(null), /Nothing playing/);
  assert.match(mprisSvg({ missing: true }), /install playerctl/);
});

test("mprisSvg escapes XML in titles", () => {
  const svg = mprisSvg({ status: "Playing", title: "A & B <c>", artist: "x" });
  assert.match(svg, /A &amp; B &lt;c&gt;/);
  assert.doesNotMatch(svg, /<c>/);
});

test("the media widget is registered", () => {
  assert.ok(listWidgets().some((w) => w.id === "media"));
});
