// Permissions doctor: checks that this user can open each GMK104 hidraw interface
// and prints the exact commands to fix it if not.
// Usage: npm run permissions
import { listInterfaces } from "./src/device.js";
import {
  probeAccess,
  explainOpenFailure,
  udevRuleInstalled,
  installCommands,
} from "./src/permissions.js";

if (process.platform !== "linux") {
  console.log("The permissions doctor only applies to Linux (hidraw).");
  process.exit(0);
}

const ruleInstalled = udevRuleInstalled();
console.log(`udev rule for 320f:xxxx: ${ruleInstalled ? "installed" : "NOT installed"}`);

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
  const { message, fix } = explainOpenFailure({ devPath: d.path, code, ruleInstalled });
  console.log(`FAIL   ${message}`);
  fix.forEach((cmd) => fixes.add(cmd));
}

if (problems === 0) {
  console.log("\nAll GMK104 interfaces are accessible.");
} else {
  if (!ruleInstalled) {
    console.log("\nRun these, then replug the keyboard:");
    console.log(`  ${installCommands().join("\n  ")}`);
  } else if (fixes.size) {
    console.log("\nTry, then replug the keyboard:");
    console.log(`  ${[...fixes].join("\n  ")}`);
  }
  process.exitCode = 1;
}
