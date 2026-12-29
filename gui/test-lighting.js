// Unit tests for the VIA lighting codec against a fake keyboard that models the
// custom-channel commands (0x07 set / 0x08 get / 0x09 save). No hardware needed.
// Run:  node --test test-lighting.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  getLighting,
  setLighting,
  saveLighting,
  RGB_MATRIX_CHANNEL,
  LIGHT_VALUE,
  LIGHTING_EFFECTS,
  BREATHE_EFFECT,
  STATIC_EFFECT,
} from "./src/lighting.js";

// Fake node-hid device: holds the four RGB-Matrix values and answers VIA
// custom-lighting transactions. write() stashes the request (minus report id),
// readTimeout() returns the matching 32-byte reply.
function fakeKeeb(initial = {}) {
  const store = { brightness: 0, effect: 0, speed: 0, hue: 0, sat: 0, ...initial };
  let saved = null;
  let req = null;
  const reply = (bytes) => {
    const b = Buffer.alloc(32);
    Buffer.from(bytes).copy(b);
    return b;
  };
  const V = LIGHT_VALUE;
  return {
    store,
    get saved() {
      return saved;
    },
    write(bytes) {
      req = bytes.slice(1);
    }, // strip the leading report id
    readTimeout() {
      const [cmd, channel, valueId] = req;
      assert.equal(channel, RGB_MATRIX_CHANNEL, "channel must be RGB-Matrix (3)");
      if (cmd === 0x08) {
        // GET -> [cmd, ch, valueId, ...data]
        const data =
          valueId === V.color
            ? [store.hue, store.sat]
            : valueId === V.brightness
              ? [store.brightness]
              : valueId === V.effect
                ? [store.effect]
                : valueId === V.speed
                  ? [store.speed]
                  : [0];
        return reply([cmd, channel, valueId, ...data]);
      }
      if (cmd === 0x07) {
        // SET
        const data = req.slice(3);
        if (valueId === V.color) {
          store.hue = data[0];
          store.sat = data[1];
        } else if (valueId === V.brightness) store.brightness = data[0];
        else if (valueId === V.effect) store.effect = data[0];
        else if (valueId === V.speed) store.speed = data[0];
        return reply(req); // firmware echoes the request
      }
      if (cmd === 0x09) {
        saved = { ...store };
        return reply([cmd, channel]);
      }
      throw new Error(`unexpected cmd 0x${cmd.toString(16)}`);
    },
    close() {},
  };
}

test("getLighting reads all four global values", () => {
  const dev = fakeKeeb({ brightness: 200, effect: 5, speed: 120, hue: 85, sat: 255 });
  assert.deepEqual(getLighting(dev), { brightness: 200, effect: 5, speed: 120, hue: 85, sat: 255 });
});

test("setLighting writes a subset and leaves other fields untouched", () => {
  const dev = fakeKeeb({ brightness: 1, effect: 1, speed: 1, hue: 1, sat: 1 });
  const written = setLighting(dev, { brightness: 3, effect: 7 });
  assert.deepEqual(written, ["brightness", "effect"]);
  assert.equal(dev.store.brightness, 3);
  assert.equal(dev.store.effect, 7);
  assert.equal(dev.store.speed, 1); // unchanged
  assert.equal(dev.store.hue, 1);
});

test("a hue-only color patch preserves the current saturation", () => {
  const dev = fakeKeeb({ hue: 10, sat: 222 });
  setLighting(dev, { hue: 90 });
  assert.equal(dev.store.hue, 90);
  assert.equal(dev.store.sat, 222); // read back and kept
});

test("brightness is clamped to the 0-4 range the firmware accepts", () => {
  const dev = fakeKeeb();
  setLighting(dev, { brightness: 999, speed: -5 });
  assert.equal(dev.store.brightness, 4);
  assert.equal(dev.store.speed, 0);
});

test("setLighting + getLighting round-trips every field", () => {
  const dev = fakeKeeb();
  setLighting(dev, { brightness: 3, effect: 12, speed: 200, hue: 170, sat: 140 });
  assert.deepEqual(getLighting(dev), {
    brightness: 3,
    effect: 12,
    speed: 200,
    hue: 170,
    sat: 140,
  });
});

test("saveLighting issues the custom-save command", () => {
  const dev = fakeKeeb({ brightness: 99 });
  saveLighting(dev);
  assert.deepEqual(dev.saved, dev.store);
});

test("Lighting effects match the bundled VIA definition's firmware menu", () => {
  const def = JSON.parse(
    readFileSync(new URL("../ZUOYA-GMK104-USB.json", import.meta.url), "utf8")
  );
  const backlight = def.menus[0].content.find((m) => m.label === "Backlight").content;
  const effect = backlight.find((c) => c.label === "Effect");
  assert.deepEqual(
    LIGHTING_EFFECTS.map(({ id, key }) => ({ id, key })),
    effect.options.map(([key, id]) => ({ id, key }))
  );
  // The firmware's own indices: LIGHT_MODE=6 is the steady pattern, BREATHE_MODE=5 pulses.
  assert.equal(LIGHTING_EFFECTS.find((e) => e.id === STATIC_EFFECT).key, "LIGHT_MODE");
  assert.equal(LIGHTING_EFFECTS.find((e) => e.id === BREATHE_EFFECT).key, "BREATHE_MODE");
  // Channel/value ids agree with the VIA JSON control mapping too.
  for (const [label, valueId] of [
    ["Brightness", LIGHT_VALUE.brightness],
    ["Effect", LIGHT_VALUE.effect],
    ["Effect Speed", LIGHT_VALUE.speed],
    ["Color", LIGHT_VALUE.color],
  ]) {
    const c = backlight.find((x) => x.label === label);
    assert.deepEqual(c.content, [
      `id_qmk_rgb_matrix_${label.toLowerCase().replace(" ", "_")}`,
      RGB_MATRIX_CHANNEL,
      valueId,
    ]);
  }
});
