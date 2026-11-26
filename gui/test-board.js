// Tests for loaded VIA board definitions: ID parsing, layout validation, and the
// bundled GMK104 definition. Run: node --test test-board.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseViaBoard, describeBoard } from "./src/board.js";

const gmkDef = JSON.parse(
  readFileSync(new URL("../ZUOYA-GMK104-USB.json", import.meta.url), "utf8")
);

const minimalDef = (overrides = {}) => ({
  name: "Mini",
  vendorId: "0x1234",
  productId: "0x0001",
  matrix: { rows: 1, cols: 2 },
  layouts: { keymap: [["0,0", "0,1"]] },
  ...overrides,
});

test("bundled GMK104 definition yields its VID/PID and matrix", () => {
  const board = parseViaBoard(gmkDef);
  assert.equal(board.vendorId, 0x320f);
  assert.deepEqual(board.productIds, [0x5055]);
  assert.equal(board.layout.rows, 8);
  assert.equal(board.layout.cols, 15);
  assert.equal(board.gmk, false);
});

test("accepts numeric as well as hex-string IDs", () => {
  const board = parseViaBoard(minimalDef({ vendorId: 0x1234, productId: 1 }));
  assert.equal(board.vendorId, 0x1234);
  assert.deepEqual(board.productIds, [1]);
});

test("rejects an out-of-range or malformed vendorId", () => {
  assert.throws(() => parseViaBoard(minimalDef({ vendorId: "0x10000" })), /vendorId/);
  assert.throws(() => parseViaBoard(minimalDef({ vendorId: "nope" })), /vendorId/);
});

test("rejects a definition whose keys fall outside the matrix", () => {
  const def = minimalDef({ matrix: { rows: 1, cols: 1 } });
  assert.throws(() => parseViaBoard(def), /outside the 1x1 matrix/);
});

test("describeBoard formats IDs as four-digit hex for the UI", () => {
  const info = describeBoard(parseViaBoard(minimalDef()));
  assert.equal(info.vendorId, "0x1234");
  assert.deepEqual(info.productIds, ["0x0001"]);
  assert.equal(info.gmk, false);
});
