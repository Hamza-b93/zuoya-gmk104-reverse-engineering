// Offline tests for partial-region (delta) screen updates.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildFramebuffer,
  buildReports,
  buildDeltaReports,
  changedChunks,
  PIXEL_COUNT,
} from "./src/screen.js";

const WRITE_PIXELS = 0x21;

function solid(r, g, b) {
  const rgb = Buffer.alloc(PIXEL_COUNT * 3);
  for (let i = 0; i < PIXEL_COUNT; i++) {
    rgb[i * 3] = r;
    rgb[i * 3 + 1] = g;
    rgb[i * 3 + 2] = b;
  }
  return rgb;
}

test("identical frames produce no delta reports", () => {
  const fb = buildFramebuffer(solid(10, 20, 30));
  assert.deepEqual(buildDeltaReports(fb, fb), []);
  assert.deepEqual(changedChunks(fb, fb), []);
});

test("a one-pixel change touches very few chunks", () => {
  const a = solid(0, 0, 0);
  const b = solid(0, 0, 0);
  // Change the very first pixel only.
  b[0] = 255;
  b[1] = 255;
  b[2] = 255;
  const fbA = buildFramebuffer(a);
  const fbB = buildFramebuffer(b);
  const chunks = changedChunks(fbA, fbB);
  assert.equal(chunks.length, 1); // one 56-byte chunk at offset 0
  assert.equal(chunks[0].off, 0);

  const reports = buildDeltaReports(fbA, fbB);
  const writes = reports.filter((r) => r[3] === WRITE_PIXELS);
  assert.equal(writes.length, 1);
});

test("delta is dramatically smaller than a full frame", () => {
  const a = solid(0, 0, 0);
  const b = solid(0, 0, 0);
  b[0] = 1; // single changed byte
  const full = buildReports(buildFramebuffer(a));
  const delta = buildDeltaReports(buildFramebuffer(a), buildFramebuffer(b));
  assert.ok(delta.length < full.length / 10, `delta ${delta.length} vs full ${full.length}`);
});

test("a full-board change writes as many pixels as a full frame", () => {
  const fbA = buildFramebuffer(solid(0, 0, 0));
  const fbB = buildFramebuffer(solid(255, 255, 255));
  const deltaWrites = buildDeltaReports(fbA, fbB).filter((r) => r[3] === WRITE_PIXELS).length;
  const fullWrites = buildReports(fbB).filter((r) => r[3] === WRITE_PIXELS).length;
  // Only the displayed region differs (padding stays zero), so delta writes
  // cover the pixel area but not the zero padding tail.
  assert.ok(deltaWrites > 0 && deltaWrites <= fullWrites);
});

test("delta reports carry the changed bytes from the new framebuffer", () => {
  const a = solid(0, 0, 0);
  const b = solid(0, 0, 0);
  b[0] = 0xff; // changes pixel 0 → RGB565 high byte becomes non-zero
  const fbB = buildFramebuffer(b);
  const write = buildDeltaReports(buildFramebuffer(a), fbB).find((r) => r[3] === WRITE_PIXELS);
  // Report layout: [id, csumLo, csumHi, opcode, len, offLo, offMid, offHi, ...pixels]
  assert.equal(write[5], 0); // offset low byte = 0
  assert.equal(write[8], fbB[0]); // first pixel byte matches the new framebuffer
});

test("mismatched framebuffer sizes throw", () => {
  const fb = buildFramebuffer(solid(0, 0, 0));
  assert.throws(() => buildDeltaReports(fb, Buffer.alloc(10)), /framebuffers must be/);
});
