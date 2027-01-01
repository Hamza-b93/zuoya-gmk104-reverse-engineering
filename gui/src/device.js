// Device discovery for the ZUOYA GMK104 over hidraw.
// Matches the keyboard by VID and picks interfaces by HID usage page.
import HID from "node-hid";
import { describeOpenFailure } from "./permissions.js";

export const VENDOR_ID = 0x320f;
export const PRODUCT_IDS = [0x5055 /* wired */, 0x5088 /* 2.4G */];

// Usage pages of the vendor interfaces (from the RE docs).
export const USAGE = {
  VIA: 0xff60, // keymap / RGB / macros  (interface 1)
  SCREEN: 0xff1c, // color-screen upload    (interface 3)
  OTA: 0xffef, // firmware OTA           (interface 2)
};

// The VID/PIDs we match. Defaults to the GMK104; a loaded VIA board replaces it.
let target = { vendorId: VENDOR_ID, productIds: PRODUCT_IDS };

export function setTarget({ vendorId, productIds }) {
  target = { vendorId, productIds: [...productIds] };
}

export function getTarget() {
  return { vendorId: target.vendorId, productIds: [...target.productIds] };
}

// Return all HID interfaces of the active keyboard visible to the OS.
export function listInterfaces() {
  return HID.devices().filter(
    (d) => d.vendorId === target.vendorId && target.productIds.includes(d.productId)
  );
}

// Find the device-info entry for a given usage page (VIA / SCREEN / OTA).
export function findInterface(usagePage) {
  const matches = listInterfaces().filter((d) => d.usagePage === usagePage);
  // Prefer an entry that actually carries a path we can open.
  return matches.find((d) => d.path) || matches[0] || null;
}

// Open the interface for a usage page; throws a helpful error if absent.
export function openInterface(usagePage) {
  const info = findInterface(usagePage);
  if (!info || !info.path) {
    const ifaces = listInterfaces();
    const have = ifaces.map((d) => `0x${(d.usagePage ?? 0).toString(16)}`);
    const modes = ifaces.map((d) => MODE_BY_PRODUCT_ID[`0x${d.productId.toString(16)}`]);
    const wirelessOnly = modes.some(Boolean) && !modes.includes("wired");
    let why;
    if (wirelessOnly)
      why =
        "The keyboard is connected wirelessly (2.4 GHz) — configuration needs a wired USB connection.";
    else if (have.length)
      why = `Interfaces seen: ${have.join(", ")}. Check permissions on /dev/hidraw*.`;
    else why = "No GMK104 interfaces seen at all — is it plugged in (wired mode) and readable?";
    throw new Error(
      `GMK104 interface with usage page 0x${usagePage.toString(16)} not found. ${why}`
    );
  }
  try {
    return new HID.HID(info.path);
  } catch (err) {
    throw new Error(describeOpenFailure(info.path, err), { cause: err });
  }
}

export function describe() {
  return listInterfaces().map((d) => ({
    path: d.path,
    product: d.product,
    usagePage: d.usagePage ? `0x${d.usagePage.toString(16)}` : undefined,
    usage: d.usage,
    interface: d.interface,
    productId: `0x${d.productId.toString(16)}`,
  }));
}

const MODE_BY_PRODUCT_ID = { "0x5055": "wired", "0x5088": "2.4G" };

// Summarize `describe()` output for the UI: connection mode (wired / 2.4G, from
// the product ID), which vendor interfaces are present, and a `key` that changes
// whenever the set of interfaces does (used to detect hotplug).
export function summarizeConnection(ifaces) {
  const modes = [...new Set(ifaces.map((d) => MODE_BY_PRODUCT_ID[d.productId]).filter(Boolean))];
  const usages = new Set(ifaces.map((d) => d.usagePage));
  const hasUsage = (usage) => usages.has(`0x${usage.toString(16)}`);
  return {
    connected: ifaces.length > 0,
    mode: modes.length ? modes.join(" + ") : null,
    via: hasUsage(USAGE.VIA),
    screen: hasUsage(USAGE.SCREEN),
    ota: hasUsage(USAGE.OTA),
    key: ifaces
      .map((d) => d.path)
      .sort()
      .join("|"),
  };
}

// Whether configuration (VIA keymap/macros/lighting + screen) is allowed for the
// current connection. Those features need the wired USB vendor interfaces, so a
// known wireless-only connection (2.4G) locks them. An unknown mode (e.g. a
// third-party VIA board definition) is left unlocked.
export function configurationAccess(status = {}) {
  const mode = typeof status.mode === "string" ? status.mode : null;
  const wired = !!mode && mode.split("+").some((m) => m.trim() === "wired");
  const locked = !!status.connected && !!mode && !wired;
  const modeLabel = mode ? mode.replace(/\+/g, " + ") : "wireless";
  const reason = locked
    ? `Wired USB required — the ${modeLabel} connection doesn't expose the keyboard's ` +
      "configuration interfaces (keymap, macros, lighting, screen). Connect the keyboard " +
      "with its USB cable to change these settings."
    : null;
  return { wired, configLocked: locked, configLockReason: reason };
}
