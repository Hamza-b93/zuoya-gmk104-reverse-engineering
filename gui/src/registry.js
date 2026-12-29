// Known-keyboard registry. The app is built around the ZUOYA GMK104, but the
// device layer keys everything off HID usage pages, so other VIA keyboards on
// the same Evision/Telink-style stack can be added here without touching code.
//
// Each entry describes how to recognize a board and which vendor interfaces it
// exposes. `usagePages` are the ones this app knows how to drive.

// Vendor interface usage pages this app understands.
export const USAGE = {
  VIA: 0xff60, // keymap / layers / macros (VIA bulk-buffer protocol)
  SCREEN: 0xff1c, // color-screen image upload (GMK104-style)
  OTA: 0xffef, // firmware OTA
};

// Capabilities we can light up when a given usage page is present.
export const CAPABILITY = {
  [USAGE.VIA]: "keymap",
  [USAGE.SCREEN]: "screen",
  [USAGE.OTA]: "ota",
};

export const KNOWN_KEYBOARDS = [
  {
    id: "zuoya-gmk104",
    name: "ZUOYA GMK104",
    vendorId: 0x320f,
    productIds: { 0x5055: "wired (USB)", 0x5088: "2.4GHz dongle" },
    via: "ZUOYA-GMK104-USB.json",
    notes: "Fully supported: keymap read/write, 240x135 RGB565 screen upload.",
  },
  // Add more boards here. A board is a candidate for this app if it exposes a
  // VIA interface (usage page 0xFF60); the screen tool additionally needs a
  // 0xFF1C interface that speaks the GMK104 upload protocol (needs confirming
  // per board — that's what a diagnostic dump is for).
];

// Find a known keyboard by VID/PID (PID optional).
export function matchKeyboard(vendorId, productId) {
  return (
    KNOWN_KEYBOARDS.find(
      (k) => k.vendorId === vendorId && (productId == null || productId in k.productIds)
    ) ?? null
  );
}

// Pick the keyboard to drive from a list of HID interfaces (e.g. node-hid
// devices). Prefers one exposing the VIA interface, then matches it against the
// registry. Returns null when no usable device is present; `entry` is null for
// an unknown board (the caller shows the "unsupported board" state).
export function detectBoard(devices = []) {
  const list = (Array.isArray(devices) ? devices : []).filter(
    (d) => d && Number.isInteger(d.vendorId) && Number.isInteger(d.productId)
  );
  if (list.length === 0) return null;
  const chosen = list.find((d) => d.usagePage === USAGE.VIA) ?? list[0];
  const entry = matchKeyboard(chosen.vendorId, chosen.productId);
  return {
    vendorId: chosen.vendorId,
    productId: chosen.productId,
    product: chosen.product ?? chosen.manufacturer ?? null,
    hasVia: list.some((d) => d.usagePage === USAGE.VIA),
    entry,
  };
}

export function usageLabel(usagePage) {
  for (const [name, page] of Object.entries(USAGE)) if (page === usagePage) return name;
  return null;
}
