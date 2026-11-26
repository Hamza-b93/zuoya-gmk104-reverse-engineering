// Unit tests for the connection summary used by the header badge and hotplug
// refresh. Pure: fed with describe()-shaped data, no HID access.
// Run: node --test test-device.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { summarizeConnection } from "./src/device.js";

const iface = (productId, usagePage, path) => ({ productId, usagePage, path });

test("summarizeConnection reports nothing connected for an empty list", () => {
  const st = summarizeConnection([]);
  assert.equal(st.connected, false);
  assert.equal(st.mode, null);
  assert.equal(st.via, false);
});

test("summarizeConnection labels wired vs 2.4G from the product ID", () => {
  const wired = summarizeConnection([iface("0x5055", "0xff60", "/dev/hidraw1")]);
  assert.equal(wired.mode, "wired");
  assert.equal(wired.via, true);
  const dongle = summarizeConnection([iface("0x5088", "0xff60", "/dev/hidraw2")]);
  assert.equal(dongle.mode, "2.4G");
});

test("summarizeConnection flags which vendor interfaces are present", () => {
  const st = summarizeConnection([
    iface("0x5055", "0xff60", "/dev/hidraw1"),
    iface("0x5055", "0xff1c", "/dev/hidraw3"),
  ]);
  assert.deepEqual([st.via, st.screen, st.ota], [true, true, false]);
});

test("summarizeConnection key changes when the set of interfaces changes", () => {
  const a = summarizeConnection([iface("0x5055", "0xff60", "/dev/hidraw1")]);
  const same = summarizeConnection([iface("0x5055", "0xff60", "/dev/hidraw1")]);
  const moved = summarizeConnection([iface("0x5088", "0xff60", "/dev/hidraw4")]);
  assert.equal(a.key, same.key);
  assert.notEqual(a.key, moved.key);
  assert.notEqual(a.key, summarizeConnection([]).key);
});
