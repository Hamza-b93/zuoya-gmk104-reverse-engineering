// Linux HID permission diagnostics: why can't we open a GMK104 hidraw node,
// and which commands fix it. Pure helpers are exported for tests.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RULE_FILE = "70-zuoya-via.rules";
const VENDOR_RULE = /ATTRS\{idVendor\}=="320f"/i;
// systemd's 73-seat-late.rules runs the uaccess builtin; a rule that sets
// TAG+="uaccess" later than that (e.g. the old 92-zuoya-via.rules) is ignored.
const UACCESS_PRIORITY_LIMIT = 73;

export const UDEV_RULE_NAME = RULE_FILE;
export const UDEV_RULE_DIRS = ["/etc/udev/rules.d", "/run/udev/rules.d", "/usr/lib/udev/rules.d"];
export const UDEV_RULE_DEST = `/etc/udev/rules.d/${RULE_FILE}`;
export const LEGACY_UDEV_RULE_DEST = "/etc/udev/rules.d/92-zuoya-via.rules";

const DEV_RULE_SOURCE = fileURLToPath(new URL("../../linux/70-zuoya-via.rules", import.meta.url));
const PACKAGED_RULE_SOURCE = process.resourcesPath
  ? path.join(process.resourcesPath, RULE_FILE)
  : null;
export const UDEV_RULE_SOURCE =
  PACKAGED_RULE_SOURCE && fs.existsSync(PACKAGED_RULE_SOURCE)
    ? PACKAGED_RULE_SOURCE
    : DEV_RULE_SOURCE;

export function ruleFilePriority(filename) {
  const m = /^(\d+)-.*\.rules$/.exec(filename);
  return m ? Number(m[1]) : null;
}

export function ruleFileEffective(filename) {
  const priority = ruleFilePriority(filename);
  return priority !== null && priority < UACCESS_PRIORITY_LIMIT;
}

// Find GMK104 rules in the udev rule directories, split into ones that run
// early enough for uaccess and stale ones that run too late.
export function scanUdevRules(dirs = UDEV_RULE_DIRS) {
  const dirList = Array.isArray(dirs) ? dirs : [dirs];
  const effective = [];
  const stale = [];
  for (const dir of dirList) {
    let files;
    try {
      files = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const file of files) {
      if (!file.endsWith(".rules")) continue;
      try {
        if (!VENDOR_RULE.test(fs.readFileSync(path.join(dir, file), "utf8"))) continue;
      } catch {
        continue;
      }
      (ruleFileEffective(file) ? effective : stale).push({ dir, file });
    }
  }
  return { installed: effective.length > 0, effective, stale };
}

// True if an effective (pre-73) .rules file grants access to the GMK104 vendor id.
export function udevRuleInstalled(dirs = UDEV_RULE_DIRS) {
  return scanUdevRules(dirs).installed;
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
  return [
    `sudo cp "${src}" "${dest}"`,
    `sudo rm -f "${LEGACY_UDEV_RULE_DEST}"`,
    ...reloadCommands(),
  ];
}

export function reloadCommands() {
  return ["sudo udevadm control --reload-rules", "sudo udevadm trigger"];
}

// Plain-language explanation of an access failure, with the next step.
export function explainOpenFailure({ devPath, code, ruleInstalled, staleRules = [] }) {
  if (code === "EACCES" || code === "EPERM") {
    if (!ruleInstalled) {
      if (staleRules.length) {
        const names = staleRules.map((r) => r.file ?? r).join(", ");
        return {
          kind: "rule-outdated",
          message:
            `Permission denied on ${devPath}: the installed udev rule (${names}) runs ` +
            "after systemd's 73-seat-late.rules, so its uaccess tag is never applied. " +
            "Reinstall it as 70-zuoya-via.rules and remove the old rule.",
          fix: installCommands(),
        };
      }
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
  const { installed, stale } = scanUdevRules();
  const { message, fix } = explainOpenFailure({
    devPath,
    code,
    ruleInstalled: installed,
    staleRules: stale,
  });
  return fix.length ? `${message}\nFix: ${fix.join(" && ")}` : message;
}
