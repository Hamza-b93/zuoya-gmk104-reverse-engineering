// Offline tests for the KDE Plasma / freedesktop notifications widget:
// the dbus-monitor parser, word-wrap, SVG, and the live monitor wired to a
// fake spawn. No real D-Bus, no subprocess.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  createNotifyParser,
  parseNotifyText,
  wrapText,
  notificationsSvg,
  ensureMonitor,
  notificationsScene,
  stopNotificationMonitor,
  _resetNotificationsState,
  _setLatestNotification,
  NOTIFY_TTL_MS,
} from "./src/providers/notifications.js";

// A real `dbus-monitor "…member='Notify'"` capture (notify-send "Test Summary"
// "Hello from Claude body text" --app-name=TestApp).
const CAPTURE = `signal time=1795991605.447592 sender=org.freedesktop.DBus -> destination=:1.434 serial=4294967295 path=/org/freedesktop/DBus; interface=org.freedesktop.DBus; member=NameAcquired
   string ":1.434"
method call time=1795991605.497431 sender=:1.435 -> destination=:1.11 serial=9 path=/org/freedesktop/Notifications; interface=org.freedesktop.Notifications; member=Notify
   string "TestApp"
   uint32 0
   string ""
   string "Test Summary"
   string "Hello from Claude body text"
   array [
   ]
   array [
      dict entry(
         string "urgency"
         variant             byte 1
      )
      dict entry(
         string "sender-pid"
         variant             int64 584899
      )
   ]
   int32 -1
`;

test("parseNotifyText pulls app/summary/body from a real capture", () => {
  const out = parseNotifyText(CAPTURE);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0], {
    app: "TestApp",
    summary: "Test Summary",
    body: "Hello from Claude body text",
  });
});

test("hint keys (urgency, sender-pid) are not mistaken for args", () => {
  const out = parseNotifyText(CAPTURE);
  // body must be the real body, not a hint string nested in the array
  assert.equal(out[0].body, "Hello from Claude body text");
  assert.notEqual(out[0].summary, "urgency");
});

test("an empty body is tolerated", () => {
  const blob = `method call sender=:1.1 -> destination=:1.11 member=Notify
   string "App"
   uint32 0
   string ""
   string "Just a title"
   string ""
   array [
   ]
   array [
   ]
   int32 -1
`;
  const out = parseNotifyText(blob);
  assert.deepEqual(out, [{ app: "App", summary: "Just a title", body: "" }]);
});

test("multiple Notify calls in one stream are all parsed, in order", () => {
  const out = parseNotifyText(CAPTURE + CAPTURE.replace("Test Summary", "Second"));
  assert.equal(out.length, 2);
  assert.equal(out[0].summary, "Test Summary");
  assert.equal(out[1].summary, "Second");
});

test("createNotifyParser works incrementally, line by line", () => {
  const got = [];
  const feed = createNotifyParser((n) => got.push(n));
  for (const line of CAPTURE.split("\n")) feed(line);
  assert.equal(got.length, 1);
  assert.equal(got[0].app, "TestApp");
});

test("wrapText wraps within width and caps line count with an ellipsis", () => {
  const lines = wrapText("the quick brown fox jumps over the lazy dog again", 12, 2);
  assert.equal(lines.length, 2);
  for (const l of lines) assert.ok(l.length <= 12, `"${l}" within 12`);
  assert.ok(lines[lines.length - 1].endsWith("…"), "overflow is ellipsized");
});

test("wrapText hard-breaks a word longer than the width", () => {
  const lines = wrapText("supercalifragilisticexpialidocious", 10, 3);
  assert.ok(lines.length >= 1);
  assert.ok(lines[0].length <= 10);
});

test("wrapText on empty input is an empty array", () => {
  assert.deepEqual(wrapText("", 10, 2), []);
  assert.deepEqual(wrapText(null, 10, 2), []);
});

test("notificationsSvg idle placeholder when there is nothing", () => {
  const svg = notificationsSvg(null);
  assert.match(svg, /No notifications/);
});

test("notificationsSvg escapes XML in summary/body", () => {
  const svg = notificationsSvg({ app: "A&B", summary: "<b>hi</b>", body: "x & y" });
  assert.doesNotMatch(svg, /<b>hi<\/b>/);
  assert.match(svg, /&lt;b&gt;hi/);
  assert.match(svg, /x &amp; y/);
});

// --- live monitor, with a fake spawn ---
function fakeChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stdout.setEncoding = () => {};
  child.kill = () => {
    child.killed = true;
  };
  return child;
}

test("ensureMonitor feeds stdout into latest, and scene renders it", () => {
  _resetNotificationsState();
  const child = fakeChild();
  const spawnFn = () => child;
  ensureMonitor(spawnFn);
  child.stdout.emit("data", CAPTURE);
  const svg = notificationsScene();
  assert.match(svg, /Test Summary/);
  assert.match(svg, /TESTAPP/); // app label is upper-cased
  stopNotificationMonitor();
});

test("ensureMonitor is idempotent (one child even if called twice)", () => {
  _resetNotificationsState();
  let spawned = 0;
  const spawnFn = () => {
    spawned++;
    return fakeChild();
  };
  ensureMonitor(spawnFn);
  ensureMonitor(spawnFn);
  assert.equal(spawned, 1);
  stopNotificationMonitor();
});

test("a notification older than the TTL falls back to idle", () => {
  _resetNotificationsState();
  ensureMonitor(() => fakeChild()); // fake so the scene never spawns real dbus-monitor
  _setLatestNotification({ app: "X", summary: "old", body: "", at: 1000 });
  const fresh = notificationsScene(1000 + NOTIFY_TTL_MS - 1);
  assert.match(fresh, /old/);
  const stale = notificationsScene(1000 + NOTIFY_TTL_MS + 1);
  assert.match(stale, /No notifications/);
  stopNotificationMonitor();
});

test("spawn failure degrades to the idle placeholder (no throw)", () => {
  _resetNotificationsState();
  const spawnFn = () => {
    throw new Error("dbus-monitor: not found");
  };
  assert.equal(ensureMonitor(spawnFn), null);
  // With no monitor and nothing captured, the scene is the idle placeholder.
  assert.match(notificationsSvg(null), /No notifications/);
});

test("stopNotificationMonitor kills the child", () => {
  _resetNotificationsState();
  const child = fakeChild();
  ensureMonitor(() => child);
  stopNotificationMonitor();
  assert.equal(child.killed, true);
});
