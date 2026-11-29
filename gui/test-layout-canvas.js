// Offline tests for custom screen layouts: pure rendering + the runner
// (snapshot, rasterizer, stream, timers all injected).
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderLayout, clampElement, ELEMENT_TYPES } from "./src/layout-canvas.js";
import { layoutSnapshot } from "./src/layout-snapshot.js";
import { LayoutRunner } from "./src/layout-runner.js";

const snap = { time: "12:34:56", date: "Mon Jan 1", cpu: 42, mem: 70, temp: 55, uptime: "3h 10m" };

test("text / time / date elements render their content", () => {
  const svg = renderLayout(
    {
      elements: [
        { type: "text", x: 10, y: 20, text: "Hi" },
        { type: "time", x: 90, y: 40 },
        { type: "date", x: 90, y: 60 },
      ],
    },
    snap
  );
  assert.match(svg, />Hi</);
  assert.match(svg, />12:34:56</);
  assert.match(svg, />Mon Jan 1</);
});

test("field binding resolves with prefix/suffix", () => {
  const svg = renderLayout(
    { elements: [{ type: "field", x: 0, y: 0, binding: "cpu", prefix: "CPU ", suffix: "%" }] },
    snap
  );
  assert.match(svg, />CPU 42%</);
});

test("meter draws a proportional bar and a percentage", () => {
  const svg = renderLayout(
    { elements: [{ type: "meter", x: 10, y: 10, w: 100, h: 12, binding: "mem", label: "MEM" }] },
    snap
  );
  assert.match(svg, /width="70"/); // 70% of 100
  assert.match(svg, />70%</);
  assert.match(svg, />MEM</);
});

test("meter clamps out-of-range values", () => {
  const over = renderLayout(
    { elements: [{ type: "meter", x: 0, y: 0, w: 50, binding: "cpu" }] },
    { cpu: 150 }
  );
  assert.match(over, /width="50"/); // clamped to 100% → full width
});

test("unknown bindings and types render safely (no throw, blank)", () => {
  assert.doesNotThrow(() =>
    renderLayout({ elements: [{ type: "field", binding: "nope" }, { type: "bogus" }] }, snap)
  );
});

test("XML in text is escaped", () => {
  const svg = renderLayout({ elements: [{ type: "text", x: 0, y: 0, text: "a<b>&c" }] }, snap);
  assert.match(svg, /a&lt;b&gt;&amp;c/);
});

test("clampElement keeps coordinates on the panel", () => {
  assert.deepEqual(clampElement({ x: -5, y: 999, type: "text" }).x, 0);
  assert.equal(clampElement({ x: 300, y: 10 }).x, 180);
  assert.ok(ELEMENT_TYPES.includes("meter"));
});

test("layoutSnapshot returns the documented fields", () => {
  const s = layoutSnapshot(new Date("2026-01-02T03:04:05"));
  for (const k of ["time", "date", "cpu", "mem", "temp", "uptime"]) assert.ok(k in s);
  assert.equal(typeof s.cpu, "number");
});

// --- runner ---
test("runner renders and streams on tick", async () => {
  const pushed = [];
  const runner = new LayoutRunner({
    snapshot: () => snap,
    rasterize: async (svg) => `RGB:${svg.length}`,
    stream: { push: (f) => pushed.push(f), close() {} },
    setInterval: () => 1,
    clearInterval: () => {},
  });
  runner.start({ schema: { elements: [{ type: "time", x: 90, y: 90 }] } });
  await runner.tick();
  assert.ok(pushed.length >= 2); // start() ticks once, plus our explicit tick
  assert.ok(pushed[0].startsWith("RGB:"));
});

test("runner captures a render error without throwing", async () => {
  const runner = new LayoutRunner({
    snapshot: () => snap,
    rasterize: async () => {
      throw new Error("sharp boom");
    },
    stream: { push() {}, close() {} },
    setInterval: () => 1,
    clearInterval: () => {},
  });
  runner.start({ schema: { elements: [] } });
  await runner.tick();
  assert.equal(runner.status.lastError, "sharp boom");
});

test("double start is rejected; stop clears running", () => {
  const runner = new LayoutRunner({
    snapshot: () => snap,
    rasterize: async () => "x",
    stream: { push() {}, close() {} },
    setInterval: () => 1,
    clearInterval: () => {},
  });
  runner.start({ schema: { elements: [] } });
  assert.throws(() => runner.start({ schema: { elements: [] } }), /already running/);
  assert.equal(runner.stop().running, false);
});
