// Unit tests for the VIA dynamic-macro codec (byte format <-> step lists).
// Pure encode/decode — no hardware. Run:  node --test test-macros.js
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeMacro,
  encodeMacro,
  decodeMacros,
  encodeMacros,
  macrosByteLength,
  describeMacro,
  describeMacroStep,
  findMacroBindings,
  macroKeycode,
  macroSlotFromKeycode,
  SS_QMK_PREFIX,
  SS,
  MAX_DELAY_MS,
} from "./src/macros.js";

test("text steps encode to raw ASCII bytes and back", () => {
  const steps = [{ type: "text", value: "hi!" }];
  assert.deepEqual(encodeMacro(steps), [0x68, 0x69, 0x21]);
  assert.deepEqual(decodeMacro(Buffer.from([0x68, 0x69, 0x21])), steps);
});

test("tap/down/up encode with the QMK prefix + tag + keycode", () => {
  assert.deepEqual(encodeMacro([{ type: "tap", code: 0x04 }]), [SS_QMK_PREFIX, SS.TAP, 0x04]);
  assert.deepEqual(encodeMacro([{ type: "down", code: 0xe1 }]), [SS_QMK_PREFIX, SS.DOWN, 0xe1]);
  assert.deepEqual(encodeMacro([{ type: "up", code: 0xe1 }]), [SS_QMK_PREFIX, SS.UP, 0xe1]);
});

test("a Ctrl+C macro round-trips through bytes", () => {
  const steps = [
    { type: "down", code: 0xe0 }, // LCtrl down
    { type: "tap", code: 0x06 }, // C
    { type: "up", code: 0xe0 }, // LCtrl up
  ];
  const bytes = encodeMacro(steps);
  assert.deepEqual(decodeMacro(Buffer.from(bytes)), steps);
});

test("delay encodes without any 0x00 byte and decodes exactly", () => {
  for (const ms of [0, 1, 100, 254, 255, 500, 1000, MAX_DELAY_MS]) {
    const bytes = encodeMacro([{ type: "delay", ms }]);
    assert.equal(bytes[0], SS_QMK_PREFIX);
    assert.equal(bytes[1], SS.DELAY);
    assert.ok(!bytes.includes(0x00), `delay ${ms} must not contain a 0x00 byte`);
    assert.deepEqual(decodeMacro(Buffer.from(bytes)), [{ type: "delay", ms }]);
  }
});

test("delay is clamped to the representable range", () => {
  assert.deepEqual(decodeMacro(Buffer.from(encodeMacro([{ type: "delay", ms: 99999 }]))), [
    { type: "delay", ms: MAX_DELAY_MS },
  ]);
  assert.deepEqual(decodeMacro(Buffer.from(encodeMacro([{ type: "delay", ms: -5 }]))), [
    { type: "delay", ms: 0 },
  ]);
});

test("mixed text + actions coalesce text runs on decode", () => {
  const steps = [
    { type: "text", value: "ab" },
    { type: "tap", code: 0x28 }, // Enter
    { type: "text", value: "cd" },
  ];
  assert.deepEqual(decodeMacro(Buffer.from(encodeMacro(steps))), steps);
});

test("the full buffer splits into exactly `count` macros, padding empties", () => {
  const macros = [
    [{ type: "text", value: "x" }],
    [], // empty slot
    [{ type: "tap", code: 0x04 }],
  ];
  const buf = encodeMacros(macros);
  // ('x' + \0) + (\0) + (prefix tap A + \0) = 2 + 1 + 4 = 7 bytes
  assert.equal(buf.length, 7);
  assert.deepEqual(decodeMacros(buf, 3), macros);
  // Asking for more slots than terminators pads with empty arrays.
  assert.deepEqual(decodeMacros(buf, 5), [...macros, [], []]);
});

test("macrosByteLength counts every macro + its terminator", () => {
  const macros = [[{ type: "text", value: "hey" }], [{ type: "delay", ms: 50 }]];
  // (3 + 1) + (4 + 1) = 9
  assert.equal(macrosByteLength(macros), 9);
  assert.equal(encodeMacros(macros).length, 9);
});

test("encoding refuses an un-typeable text byte", () => {
  assert.throws(() => encodeMacro([{ type: "text", value: "a\u0001b" }]), /can't contain/);
  assert.throws(() => encodeMacro([{ type: "text", value: "null\u0000here" }]), /can't contain/);
});

test("an unknown prefix tag is skipped rather than corrupting the rest", () => {
  // [prefix, 0x09 (bogus tag), 'A']: the stray prefix is dropped, then 0x09 and
  // 0x41 decode as ordinary text bytes ("\tA").
  assert.deepEqual(decodeMacro(Buffer.from([SS_QMK_PREFIX, 0x09, 0x41])), [
    { type: "text", value: "\tA" },
  ]);
});

test("macro keycodes map to slots 0..31 and back", () => {
  assert.equal(macroKeycode(0), 0x7700);
  assert.equal(macroKeycode(15), 0x770f);
  assert.equal(macroKeycode(31), 0x771f);
  assert.equal(macroSlotFromKeycode(0x7700), 0);
  assert.equal(macroSlotFromKeycode(0x771f), 31);
  assert.equal(macroSlotFromKeycode(0x7720), null);
  assert.equal(macroSlotFromKeycode(0x04), null);
  assert.equal(macroSlotFromKeycode(0x5201), null);
});

test("macro steps have a human-readable description", () => {
  assert.equal(describeMacroStep({ type: "text", value: "hi!" }), 'types "hi!"');
  assert.equal(describeMacroStep({ type: "tap", code: 0x06 }), "tap C");
  assert.equal(describeMacroStep({ type: "down", code: 0xe0 }), "hold LCtrl");
  assert.equal(describeMacroStep({ type: "up", code: 0xe0 }), "release LCtrl");
  assert.equal(describeMacroStep({ type: "delay", ms: 120 }), "wait 120 ms");
  assert.equal(describeMacro([]), "");
  assert.equal(
    describeMacro([
      { type: "down", code: 0xe0 },
      { type: "tap", code: 0x06 },
      { type: "up", code: 0xe0 },
      { type: "delay", ms: 50 },
    ]),
    "hold LCtrl → tap C → release LCtrl → wait 50 ms"
  );
});

test("findMacroBindings locates macro keys per slot and layer", () => {
  const rows = 2;
  const cols = 3;
  // layer 0: M2 at (0,1); layer 1: M2 at (1,2), M5 at (1,0)
  const keycodes = [
    0x04,
    macroKeycode(2),
    0x05,
    0x06,
    0x07,
    0x08,
    0x09,
    0x0a,
    0x0b,
    macroKeycode(5),
    0x0c,
    macroKeycode(2),
  ];
  const { bindings, ignored } = findMacroBindings(keycodes, {
    rows,
    cols,
    layerCount: 2,
    count: 4,
  });
  assert.equal(bindings.length, 4);
  assert.deepEqual(bindings[0], []);
  assert.deepEqual(bindings[2], [
    { layer: 0, row: 0, col: 1, slot: 2 },
    { layer: 1, row: 1, col: 2, slot: 2 },
  ]);
  assert.deepEqual(ignored, [{ layer: 1, row: 1, col: 0, slot: 5 }]);
});
