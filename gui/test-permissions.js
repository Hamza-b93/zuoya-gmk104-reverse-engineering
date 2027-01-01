import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  udevRuleInstalled,
  scanUdevRules,
  ruleFileEffective,
  probeAccess,
  explainOpenFailure,
  describeOpenFailure,
  installCommands,
  UDEV_RULE_SOURCE,
} from "./src/permissions.js";

const realRule = fs.readFileSync(UDEV_RULE_SOURCE, "utf8");

test("rule files must sort before systemd's 73-seat-late.rules", () => {
  assert.equal(ruleFileEffective("70-zuoya-via.rules"), true);
  assert.equal(ruleFileEffective("72-custom.rules"), true);
  assert.equal(ruleFileEffective("73-seat-late.rules"), false);
  assert.equal(ruleFileEffective("92-zuoya-via.rules"), false);
  assert.equal(ruleFileEffective("no-priority.rules"), false);
});

test("udevRuleInstalled only counts effective pre-73 GMK104 rules", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "udev-"));
  try {
    fs.writeFileSync(path.join(dir, "70-other.rules"), 'SUBSYSTEM=="usb", ATTRS{idVendor}=="1234"');
    assert.equal(udevRuleInstalled(dir), false);
    fs.writeFileSync(path.join(dir, "92-zuoya-via.rules"), realRule);
    assert.equal(udevRuleInstalled(dir), false);
    assert.equal(scanUdevRules(dir).stale.length, 1);
    fs.writeFileSync(path.join(dir, "70-zuoya-via.rules"), realRule);
    assert.equal(udevRuleInstalled(dir), true);
    assert.equal(scanUdevRules(dir).stale.length, 1);
    fs.unlinkSync(path.join(dir, "92-zuoya-via.rules"));
    assert.equal(scanUdevRules(dir).stale.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(udevRuleInstalled("/definitely/not/a/dir"), false);
});

test("probeAccess reports the errno code, or null when accessible", () => {
  assert.equal(
    probeAccess("/dev/x", () => {}),
    null
  );
  const denied = () => {
    throw Object.assign(new Error("denied"), { code: "EACCES" });
  };
  assert.equal(probeAccess("/dev/x", denied), "EACCES");
});

test("EACCES without the udev rule tells the user to install it", () => {
  const r = explainOpenFailure({ devPath: "/dev/hidraw3", code: "EACCES", ruleInstalled: false });
  assert.equal(r.kind, "rule-missing");
  assert.ok(r.fix.some((c) => c.startsWith("sudo cp ") && c.includes("70-zuoya-via.rules")));
  assert.ok(r.fix.some((c) => c.includes("rm -f") && c.includes("92-zuoya-via.rules")));
});

test("a late 92- rule is reported as outdated, not as a seat problem", () => {
  const staleRules = [{ dir: "/etc/udev/rules.d", file: "92-zuoya-via.rules" }];
  const r = explainOpenFailure({
    devPath: "/dev/hidraw2",
    code: "EACCES",
    ruleInstalled: false,
    staleRules,
  });
  assert.equal(r.kind, "rule-outdated");
  assert.match(r.message, /73-seat-late\.rules/);
  assert.ok(r.fix.some((c) => c.startsWith("sudo cp ") && c.includes("70-zuoya-via.rules")));
  assert.ok(r.fix.some((c) => c.includes("rm -f") && c.includes("92-zuoya-via.rules")));
  assert.ok(installCommands().some((c) => c.includes("70-zuoya-via.rules")));
});

test("EACCES with the rule installed points at replug/seat, not reinstall", () => {
  const r = explainOpenFailure({ devPath: "/dev/hidraw3", code: "EACCES", ruleInstalled: true });
  assert.equal(r.kind, "rule-not-applied");
  assert.ok(!r.fix.some((c) => c.includes("sudo cp")));
  assert.ok(r.fix.includes("sudo udevadm trigger"));
});

test("a vanished device node is reported as unplugged, not as permissions", () => {
  const r = explainOpenFailure({ devPath: "/dev/hidraw3", code: "ENOENT", ruleInstalled: true });
  assert.equal(r.kind, "missing");
  assert.deepEqual(r.fix, []);
});

test("describeOpenFailure keeps the original message off Linux", () => {
  const msg = describeOpenFailure("/dev/hidraw3", new Error("boom"), "win32");
  assert.equal(msg, "Could not open /dev/hidraw3: boom");
});
