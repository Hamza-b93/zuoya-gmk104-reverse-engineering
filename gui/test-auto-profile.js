// Offline tests for auto-profile switching: the pure picker and the runner
// (detection, application, and timers all injected).
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickAutoProfile, gameKeyOf } from "./src/auto-profile.js";
import { AutoProfileRunner } from "./src/auto-profile-runner.js";

const mapping = { 730: "cs2-profile.json", default: "normal.json" };

test("maps a running game to its profile", () => {
  const d = pickAutoProfile({ id: 730, name: "CS2" }, mapping);
  assert.deepEqual(d, { key: "730", file: "cs2-profile.json", name: "CS2" });
});

test("falls back to default when nothing (or an unmapped game) is running", () => {
  assert.equal(pickAutoProfile(null, mapping).file, "normal.json");
  assert.equal(pickAutoProfile({ id: 999, name: "Other" }, mapping).file, "normal.json");
});

test("no default set → unmapped/no game leaves the keyboard alone", () => {
  assert.equal(pickAutoProfile(null, { 730: "cs2-profile.json" }), null);
});

test("de-dupes: an already-applied profile is not re-applied", () => {
  const cur = { key: "730", file: "cs2-profile.json" };
  assert.equal(pickAutoProfile({ id: 730, name: "CS2" }, mapping, { current: cur }), null);
});

test("switching games produces a new decision", () => {
  const cur = { key: "730", file: "cs2-profile.json" };
  const m = { 730: "cs2-profile.json", 570: "dota.json" };
  assert.equal(pickAutoProfile({ id: 570, name: "Dota" }, m, { current: cur }).file, "dota.json");
});

test("gameKeyOf", () => {
  assert.equal(gameKeyOf({ id: 730 }), "730");
  assert.equal(gameKeyOf(null), null);
});

// --- runner ---
function makeRunner() {
  const applied = [];
  let detection = null;
  const runner = new AutoProfileRunner({
    detect: async () => detection,
    apply: async (file) => applied.push(file),
    setInterval: () => 1, // no real timer; tests call tick() directly
    clearInterval: () => {},
  });
  return { runner, applied, setDetection: (d) => (detection = d) };
}

test("runner applies on a mapped game and de-dupes across ticks", async () => {
  const { runner, applied, setDetection } = makeRunner();
  runner.mapping = mapping;
  setDetection({ id: 730, name: "CS2" });
  await runner.tick();
  await runner.tick();
  assert.deepEqual(applied, ["cs2-profile.json"]);
  assert.deepEqual(runner.current, { key: "730", file: "cs2-profile.json" });
});

test("runner applies default when the game stops", async () => {
  const { runner, applied, setDetection } = makeRunner();
  runner.mapping = mapping;
  setDetection({ id: 730, name: "CS2" });
  await runner.tick();
  setDetection(null);
  await runner.tick();
  assert.deepEqual(applied, ["cs2-profile.json", "normal.json"]);
});

test("runner records the detected game in status", async () => {
  const { runner, setDetection } = makeRunner();
  runner.mapping = mapping;
  setDetection({ id: 730, name: "CS2" });
  await runner.tick();
  assert.deepEqual(runner.status.detected, { id: 730, name: "CS2" });
});

test("an apply error is logged and does not advance current", async () => {
  const { runner, setDetection } = makeRunner();
  runner._apply = async () => {
    throw new Error("device gone");
  };
  runner.mapping = mapping;
  setDetection({ id: 730, name: "CS2" });
  await runner.tick();
  assert.equal(runner.current, null);
  assert.match(runner.read(0).lines.at(-1).text, /device gone/);
});

test("start requires an apply function", () => {
  const r = new AutoProfileRunner({ detect: async () => null });
  assert.throws(() => r.start(), /apply function/);
});

test("double start is rejected", () => {
  const { runner } = makeRunner();
  runner.start({ mapping });
  assert.throws(() => runner.start({ mapping }), /already running/);
});
