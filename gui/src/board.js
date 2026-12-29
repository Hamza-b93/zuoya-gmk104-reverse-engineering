// Active keyboard definition. The GMK104 is the built-in default. A user can
// load any VIA definition (keymap only); that board then drives device matching
// and the keymap layout. GMK-only features (screen, OTA, RGB, widgets) are off.
import { buildLayout } from "./layout.js";

export const GMK_BOARD = {
  id: "zuoya-gmk104",
  name: "ZUOYA GMK104",
  vendorId: 0x320f,
  productIds: [0x5055, 0x5088],
  gmk: true,
  viaFile: "ZUOYA-GMK104-USB.json",
};

// A VIA-capable board with no definition yet: the GUI shows a graceful
// "unsupported" state pointing at `npm run doctor` / "Load keyboard…".
export function unsupportedBoard({ vendorId, productId, product } = {}) {
  const hex = (n) => `0x${(n ?? 0).toString(16).padStart(4, "0")}`;
  return {
    id: `unsupported-${hex(vendorId)}-${hex(productId)}`,
    name: product || "Unknown keyboard",
    vendorId: vendorId ?? 0,
    productIds: productId == null ? [] : [productId],
    gmk: false,
    unsupported: true,
    layout: null,
  };
}

// VIA definitions store IDs as hex strings ("0x320F") or numbers.
function parseId(value, label) {
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isInteger(n) || n <= 0 || n > 0xffff) {
    throw new Error(`VIA definition has an invalid ${label}: ${JSON.stringify(value)}`);
  }
  return n;
}

// Turn a parsed VIA JSON into a board target. Throws if the layout is unusable.
export function parseViaBoard(def) {
  if (!def || typeof def !== "object") throw new Error("VIA definition is not an object");
  const layout = buildLayout(def); // validates matrix and keymap
  const name = String(def.name || "Unnamed keyboard").trim();
  return {
    id: `via-${parseId(def.vendorId, "vendorId").toString(16)}-${parseId(def.productId, "productId").toString(16)}`,
    name,
    vendorId: parseId(def.vendorId, "vendorId"),
    productIds: [parseId(def.productId, "productId")],
    gmk: false,
    layout,
    def,
  };
}

// Human-readable IDs for the UI.
export function describeBoard(board) {
  const hex = (n) => `0x${n.toString(16).padStart(4, "0")}`;
  return {
    id: board.id,
    name: board.name,
    gmk: board.gmk,
    unsupported: !!board.unsupported,
    vendorId: hex(board.vendorId),
    productIds: board.productIds.map(hex),
  };
}
