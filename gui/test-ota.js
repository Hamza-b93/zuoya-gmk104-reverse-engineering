// Offline tests for the read-only OTA preflight helpers.
// Run: node --test test-ota.js
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OTA,
  buildVersionQuery,
  crc16Telink,
  parseOtaFirmware,
  parseVersionReply,
  probeVersion,
} from "./src/ota.js";

test("crc16Telink matches CRC-16/MODBUS check value", () => {
  assert.equal(crc16Telink(Buffer.from("123456789")), 0x4b37);
});

test("version query is the expected 64-byte FF-padded report", () => {
  const q = buildVersionQuery();
  assert.equal(q.length, OTA.REPORT_BYTES);
  assert.deepEqual([...q.subarray(0, 4)], [0x05, 0x01, 0x00, 0x00]);
  assert.ok([...q.subarray(4)].every((b) => b === 0xff));
});

test("parseVersionReply reads the version and CRC", () => {
  const reply = Buffer.alloc(64, 0xff);
  reply[0] = 0x05;
  reply[1] = 0x01;
  reply[2] = 0x08;
  reply.writeUInt32LE(0x0000010b, 4);
  reply.writeUInt32LE(0x12345678, 8);
  const parsed = parseVersionReply(reply);
  assert.equal(parsed.version, 0x10b);
  assert.equal(parsed.crc, 0x12345678);
});

test("parseVersionReply rejects short or wrong-shaped replies", () => {
  assert.equal(parseVersionReply(Buffer.alloc(3)), null);
  const wrong = Buffer.alloc(16);
  wrong[0] = 0x05;
  wrong[1] = 0x02;
  wrong[2] = 0x08;
  assert.equal(parseVersionReply(wrong), null);
});

test("probeVersion writes the query and parses a reply", () => {
  const writes = [];
  const reply = Buffer.alloc(64);
  reply[0] = 0x05;
  reply[1] = 0x01;
  reply[2] = 0x08;
  reply.writeUInt32LE(0x0000010b, 4);
  reply.writeUInt32LE(0xdeadbeef, 8);
  const dev = {
    write: (data) => writes.push(data),
    readTimeout: () => [...reply],
  };
  const res = probeVersion(dev, { timeoutMs: 50 });
  assert.equal(writes.length, 1);
  assert.equal(res.version, 0x10b);
  assert.equal(res.crc, 0xdeadbeef);
});

test("probeVersion reports timeout and unexpected replies", () => {
  const timeout = probeVersion({ write() {}, readTimeout: () => [] });
  assert.equal(timeout.timeout, true);
  const unexpected = probeVersion({ write() {}, readTimeout: () => [0x05, 0x09] });
  assert.deepEqual([...unexpected.unexpected], [0x05, 0x09]);
});

test("parseOtaFirmware reads the GMK104 Telink image header", () => {
  const buf = Buffer.alloc(64);
  buf.writeUInt32LE(64, 0);
  Buffer.from([0x4b, 0x4e, 0x4c, 0x54]).copy(buf, 8);
  const info = parseOtaFirmware(buf);
  assert.equal(info.totalSize, 64);
  assert.equal(info.hasMagic, true);
  assert.equal(info.magicOffset, 8);
  assert.equal(info.declaredSize, 64);
  assert.equal(info.sizeMatches, true);
});

test("parseOtaFirmware flags a missing marker and size mismatch", () => {
  const missing = parseOtaFirmware(Buffer.alloc(64));
  assert.equal(missing.hasMagic, false);
  assert.equal(missing.magicOffset, null);
  assert.equal(missing.sizeMatches, undefined);
  const wrong = Buffer.alloc(64);
  wrong.writeUInt32LE(32, 0);
  Buffer.from([0x4b, 0x4e, 0x4c, 0x54]).copy(wrong, 8);
  assert.equal(parseOtaFirmware(wrong).sizeMatches, false);
});
