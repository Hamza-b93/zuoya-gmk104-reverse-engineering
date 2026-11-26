// Tests for the keymap baseline used by "Reset to baseline": the saved codes must
// match the connected board's geometry before anything is written.
// Run: node --test test-keymap-baseline.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBaseline, checkBaseline } from "./src/keymap-baseline.js";

const geo = { rows: 2, cols: 2 };

test("checkBaseline returns the saved codes for a matching board", () => {
  const b = JSON.parse(JSON.stringify(buildBaseline([1, 2, 3, 4], { ...geo, layerCount: 1 })));
  assert.deepEqual(checkBaseline(b, geo), [1, 2, 3, 4]);
});

test("checkBaseline refuses a baseline saved from a different matrix", () => {
  const b = buildBaseline([1, 2, 3, 4], { rows: 1, cols: 4, layerCount: 1 });
  assert.throws(() => checkBaseline(b, geo), /Baseline is for a 1×4 matrix/);
});

test("checkBaseline refuses a truncated keymap so a partial write can't happen", () => {
  const b = buildBaseline([1, 2, 3], { ...geo, layerCount: 1 });
  assert.throws(() => checkBaseline(b, geo), /Baseline keymap has 3 codes; expected 4/);
});
