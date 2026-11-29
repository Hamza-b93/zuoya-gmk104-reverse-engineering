// Offline tests for the browser-key → HID usage map used by the macro recorder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hidFromCode, isModifier, BROWSER_TO_HID } from "./src/hid-keymap.js";

test("letters map to the HID letter block", () => {
  assert.equal(hidFromCode("KeyA"), 0x04);
  assert.equal(hidFromCode("KeyZ"), 0x1d);
});

test("digits map correctly (1→0x1e, 0→0x27)", () => {
  assert.equal(hidFromCode("Digit1"), 0x1e);
  assert.equal(hidFromCode("Digit9"), 0x26);
  assert.equal(hidFromCode("Digit0"), 0x27);
});

test("function keys F1..F12", () => {
  assert.equal(hidFromCode("F1"), 0x3a);
  assert.equal(hidFromCode("F12"), 0x45);
});

test("common keys and modifiers", () => {
  assert.equal(hidFromCode("Enter"), 0x28);
  assert.equal(hidFromCode("Space"), 0x2c);
  assert.equal(hidFromCode("ArrowUp"), 0x52);
  assert.equal(hidFromCode("ControlLeft"), 0xe0);
  assert.equal(hidFromCode("MetaRight"), 0xe7);
});

test("unmapped codes return null", () => {
  assert.equal(hidFromCode("Fn"), null);
  assert.equal(hidFromCode("MediaPlayPause"), null);
  assert.equal(hidFromCode(""), null);
});

test("isModifier only for the 0xE0..0xE7 range", () => {
  assert.equal(isModifier("ShiftLeft"), true);
  assert.equal(isModifier("KeyA"), false);
  assert.equal(isModifier("Nope"), false);
});

test("no HID usage is mapped twice", () => {
  const vals = Object.values(BROWSER_TO_HID);
  assert.equal(new Set(vals).size, vals.length);
});
