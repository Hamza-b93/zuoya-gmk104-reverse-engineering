// Offline tests for the lighting scheduler: pure slot selection + the runner
// (clock, apply, and timers injected).
import { test } from "node:test";
import assert from "node:assert/strict";
import { toMinutes, activeSlot, isValidSchedule } from "./src/light-schedule.js";
import { LightScheduleRunner } from "./src/light-schedule-runner.js";

const slots = [
  { time: "08:00", patch: { hue: 85 } },
  { time: "20:00", patch: { hue: 0 } },
  { time: "12:00", patch: { hue: 150 } },
];

test("toMinutes parses and rejects", () => {
  assert.equal(toMinutes("08:30"), 510);
  assert.equal(toMinutes("00:00"), 0);
  assert.equal(toMinutes("23:59"), 1439);
  assert.equal(toMinutes("24:00"), null);
  assert.equal(toMinutes("bad"), null);
});

test("activeSlot picks the latest passed time", () => {
  assert.equal(activeSlot(slots, 9 * 60).time, "08:00");
  assert.equal(activeSlot(slots, 13 * 60).time, "12:00");
  assert.equal(activeSlot(slots, 21 * 60).time, "20:00");
});

test("before the first slot it wraps to the last of the day (overnight)", () => {
  assert.equal(activeSlot(slots, 2 * 60).time, "20:00");
});

test("exact boundary is inclusive", () => {
  assert.equal(activeSlot(slots, 12 * 60).time, "12:00");
});

test("empty or all-invalid schedules yield null", () => {
  assert.equal(activeSlot([], 600), null);
  assert.equal(activeSlot([{ time: "bad", patch: {} }], 600), null);
});

test("isValidSchedule", () => {
  assert.equal(isValidSchedule(slots), true);
  assert.equal(isValidSchedule([]), false);
  assert.equal(isValidSchedule([{ time: "08:00" }]), false);
});

// --- runner ---
function makeRunner(startMinutes) {
  const applied = [];
  let minutes = startMinutes;
  const runner = new LightScheduleRunner({
    open: () => ({ close() {} }),
    apply: (_dev, patch) => applied.push(patch),
    now: () => minutes,
    setInterval: () => 1,
    clearInterval: () => {},
  });
  return { runner, applied, setNow: (m) => (minutes = m) };
}

test("runner applies the active slot on start", () => {
  const { runner, applied } = makeRunner(13 * 60);
  runner.start({ slots });
  assert.deepEqual(applied, [{ hue: 150 }]); // 12:00 slot
  assert.equal(runner.status.activeIndex, 2);
});

test("runner applies again only when the active slot changes", () => {
  const { runner, applied, setNow } = makeRunner(9 * 60);
  runner.start({ slots });
  runner.tick(); // still 08:00 → no re-apply
  setNow(21 * 60);
  runner.tick(); // now 20:00 slot
  assert.deepEqual(applied, [{ hue: 85 }, { hue: 0 }]);
});

test("double start is rejected; stop resets running", () => {
  const { runner } = makeRunner(600);
  runner.start({ slots });
  assert.throws(() => runner.start({ slots }), /already running/);
  assert.equal(runner.stop().running, false);
});

test("an apply error drops the device and does not advance the active slot", () => {
  const applied = [];
  let threw = false;
  const runner = new LightScheduleRunner({
    open: () => ({ close() {} }),
    apply: () => {
      threw = true;
      throw new Error("hidraw gone");
    },
    now: () => 13 * 60,
    setInterval: () => 1,
    clearInterval: () => {},
  });
  runner.start({ slots });
  assert.ok(threw);
  assert.equal(runner.status.activeIndex, null);
  assert.deepEqual(applied, []);
});
