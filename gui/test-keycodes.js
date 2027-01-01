// Offline test of the keycode name table and picker palette consistency.
// Run:  node --test test-keycodes.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { keycodeName, KEYCODE_GROUPS, KEYCODE_LABELS } from "./src/keycodes.js";

test("palette labels match keycodeName", () => {
  for (const group of KEYCODE_GROUPS) {
    for (const { code, label } of group.items) {
      assert.equal(label, keycodeName(code), `label mismatch for 0x${code.toString(16)}`);
    }
  }
});

test("palette codes are unique across groups", () => {
  const seen = new Set();
  const dups = [];
  for (const group of KEYCODE_GROUPS) {
    for (const { code } of group.items) {
      if (seen.has(code)) dups.push(code);
      seen.add(code);
    }
  }
  assert.deepEqual(dups, [], `duplicate palette codes: ${dups}`);
});

test("macro keycodes get M<n> labels", () => {
  assert.equal(keycodeName(0x7700), "M0");
  assert.equal(keycodeName(0x770f), "M15");
  assert.equal(keycodeName(0x771f), "M31");
});

test("palette covers every named keycode", () => {
  const inPalette = new Set();
  for (const group of KEYCODE_GROUPS) for (const { code } of group.items) inPalette.add(code);
  const missing = Object.keys(KEYCODE_LABELS)
    .map(Number)
    .filter((code) => !inPalette.has(code));
  assert.deepEqual(missing, [], `named keycodes missing from palette: ${missing}`);
});
