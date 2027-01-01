// Permissions doctor: checks that this user can open each GMK104 hidraw interface
// and prints the exact commands to fix it if not.
// Usage: npm run permissions
import { listInterfaces } from "./src/device.js";
import { probeAccess, explainOpenFailure, scanUdevRules } from "./src/permissions.js";

if (process.platform !== "linux") {
  console.log("The permissions doctor only applies to Linux (hidraw).");
  process.exit(0);
}

const udevRules = scanUdevRules();
const ruleInstalled = udevRules.installed;
if (ruleInstalled) {
  console.log("udev rule for 320f:xxxx: installed");
} else if (udevRules.stale.length) {
  const names = udevRules.stale.map((r) => r.file).join(", ");
  console.log(`udev rule for 320f:xxxx: installed but too late (${names})`);
} else {
  console.log("udev rule for 320f:xxxx: NOT installed");
}

const devices = listInterfaces().filter((d) => d.path);
if (devices.length === 0) {
  console.log("No GMK104 interfaces found. Is the keyboard plugged in (wired mode)?");
  process.exit(1);
}

let problems = 0;
const fixes = new Set();
for (const d of devices) {
  const code = probeAccess(d.path);
  if (!code) {
    console.log(`OK     ${d.path}  (usage page 0x${d.usagePage?.toString(16) ?? "?"})`);
    continue;
  }
  problems++;
  const { message, fix } = explainOpenFailure({
    devPath: d.path,
    code,
    ruleInstalled,
    staleRules: udevRules.stale,
  });
  console.log(`FAIL   ${message}`);
  fix.forEach((cmd) => fixes.add(cmd));
}

if (problems === 0) {
  console.log("\nAll GMK104 interfaces are accessible.");
} else {
  if (fixes.size) {
    console.log("\nRun these, then replug the keyboard:");
    console.log(`  ${[...fixes].join("\n  ")}`);
  }
  process.exitCode = 1;
}
