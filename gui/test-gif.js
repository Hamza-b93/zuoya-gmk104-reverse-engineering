// Offline tests: GIF delay clamping, real decode of a generated still image,
// and the player's frame loop (injected stream + timers, no device).
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { clampDelay, decodeGifFrames } from "./src/gif.js";
import { GifPlayer } from "./src/gif-player.js";
import { PIXEL_COUNT } from "./src/screen.js";

test("clampDelay floors and defaults", () => {
  assert.equal(clampDelay(0), 100); // 0 → default
  assert.equal(clampDelay(undefined), 100);
  assert.equal(clampDelay(10), 30); // floored to the minimum
  assert.equal(clampDelay(120), 120);
});

test("decodeGifFrames on a still image yields one screen-sized frame", async () => {
  const path = join(tmpdir(), `gif-test-${process.pid}.png`);
  const png = await sharp({
    create: { width: 12, height: 12, channels: 3, background: { r: 10, g: 20, b: 30 } },
  })
    .png()
    .toBuffer();
  writeFileSync(path, png);
  try {
    const { frames, count, animated } = await decodeGifFrames(path);
    assert.equal(count, 1);
    assert.equal(animated, false);
    assert.equal(frames[0].rgb.length, PIXEL_COUNT * 3);
  } finally {
    unlinkSync(path);
  }
});

// Drive the player's loop with a manual timer and a capturing stream.
function harness() {
  let cb = null;
  const pushed = [];
  const player = new GifPlayer({
    stream: { push: (f) => pushed.push(f), close() {} },
    setTimeout: (fn) => {
      cb = fn;
      return 1;
    },
    clearTimeout: () => {
      cb = null;
    },
  });
  player.stream = { push: (f) => pushed.push(f), close() {} };
  return { player, pushed, fire: () => cb && cb() };
}

test("player cycles frames and counts loops", () => {
  const { player, pushed, fire } = harness();
  player.frames = [
    { rgb: "a", delayMs: 10 },
    { rgb: "b", delayMs: 10 },
  ];
  player._run();
  assert.deepEqual(pushed, ["a"]);
  fire();
  assert.deepEqual(pushed, ["a", "b"]);
  fire();
  assert.deepEqual(pushed, ["a", "b", "a"]);
  assert.equal(player.loops, 1);
});

test("a single-frame GIF pushes once and stops the timer", () => {
  const { player, pushed, fire } = harness();
  player.frames = [{ rgb: "x", delayMs: 100 }];
  player._run();
  fire();
  assert.deepEqual(pushed, ["x"]);
  assert.equal(player.status.running, false);
});

test("stop halts the loop", () => {
  const { player, pushed, fire } = harness();
  player.frames = [
    { rgb: "a", delayMs: 10 },
    { rgb: "b", delayMs: 10 },
  ];
  player._run();
  player.stop();
  fire(); // no-op after stop
  assert.deepEqual(pushed, ["a"]);
});
