// Linux HID permission diagnostics: why can't we open a GMK104 hidraw node,
// and which commands fix it. Pure helpers are exported for tests.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const UDEV_RULE_SOURCE = fileURLToPath(
  new URL("../../linux/92-zuoya-via.rules", import.meta.url)
);
export const UDEV_RULE_DEST = "/etc/udev/rules.d/92-zuoya-via.rules";
const VENDOR_RULE = /ATTRS\{idVendor\}=="320f"/i;

// True if any .rules file in `dir` grants access to the GMK104 vendor id.
export function udevRuleInstalled(dir = "/etc/udev/rules.d") {
  let files;
  try {
    files = fs.readdirSync(dir);
  } catch {
    return false;
  }
  return files
    .filter((f) => f.endsWith(".rules"))
    .some((f) => {
      try {
        return VENDOR_RULE.test(fs.readFileSync(path.join(dir, f), "utf8"));
      } catch {
        return false;
      }
    });
}

// Returns the errno code if we cannot read+write `devPath`, or null if we can.
export function probeAccess(devPath, access = fs.accessSync) {
  try {
    access(devPath, fs.constants.R_OK | fs.constants.W_OK);
    return null;
  } catch (e) {
    return e.code ?? "UNKNOWN";
  }
}

export function installCommands(src = UDEV_RULE_SOURCE, dest = UDEV_RULE_DEST) {
  return [`sudo cp "${src}" "${dest}"`, ...reloadCommands()];
}

export function reloadCommands() {
  return ["sudo udevadm control --reload-rules", "sudo udevadm trigger"];
}

// Plain-language explanation of an access failure, with the next step.
export function explainOpenFailure({ devPath, code, ruleInstalled }) {
  if (code === "EACCES" || code === "EPERM") {
    if (!ruleInstalled) {
      return {
        kind: "rule-missing",
        message: `Permission denied on ${devPath}: the udev rule that grants access is not installed.`,
        fix: installCommands(),
      };
    }
    return {
      kind: "rule-not-applied",
      message:
        `Permission denied on ${devPath} although the udev rule is installed. ` +
        "Replug the keyboard, and make sure you are logged in on a local seat " +
        "(SSH and plain TTY sessions do not get uaccess access).",
      fix: reloadCommands(),
    };
  }
  if (code === "ENOENT") {
    return {
      kind: "missing",
      message: `${devPath} no longer exists: the keyboard was unplugged or switched modes.`,
      fix: [],
    };
  }
  return { kind: "other", message: `Could not open ${devPath} (${code}).`, fix: [] };
}

// Message for a failed `new HID.HID(devPath)`: adds access diagnosis on Linux.
export function describeOpenFailure(devPath, err, platform = process.platform) {
  const base = `Could not open ${devPath}: ${err?.message ?? err}`;
  if (platform !== "linux") return base;
  const code = probeAccess(devPath);
  if (!code) return base;
  const { message, fix } = explainOpenFailure({
    devPath,
    code,
    ruleInstalled: udevRuleInstalled(),
  });
  return fix.length ? `${message}\nFix: ${fix.join(" && ")}` : message;
}
