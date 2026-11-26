// Keymap baseline: a saved copy of the keymap (all layers, no lighting) used as
// the target for "Reset keymap". Kept apart from the profile library so a reset
// never touches saved profiles and profiles never change the baseline.

export const BASELINE_SCHEMA = "keeb-control/keymap-baseline";
export const BASELINE_VERSION = 1;

export function buildBaseline(keymap, { rows, cols, layerCount }, created = new Date()) {
  return {
    schema: BASELINE_SCHEMA,
    version: BASELINE_VERSION,
    created: created.toISOString(),
    device: { rows, cols, layerCount },
    keymap,
  };
}

// Check a baseline against the connected board. Returns its keymap codes or throws
// with a message that says what doesn't match.
export function checkBaseline(baseline, { rows, cols }) {
  if (baseline?.schema !== BASELINE_SCHEMA || baseline.version !== BASELINE_VERSION) {
    throw new Error("Saved keymap baseline is not in a supported format.");
  }
  const d = baseline.device ?? {};
  if (d.rows !== rows || d.cols !== cols) {
    throw new Error(`Baseline is for a ${d.rows}×${d.cols} matrix; this board is ${rows}×${cols}.`);
  }
  const expected = d.layerCount * rows * cols;
  if (!Array.isArray(baseline.keymap) || baseline.keymap.length !== expected) {
    throw new Error(
      `Baseline keymap has ${baseline.keymap?.length ?? 0} codes; expected ${expected}.`
    );
  }
  return baseline.keymap;
}
