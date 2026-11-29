// Map a browser KeyboardEvent.code (physical key, layout-independent) to the
// 8-bit HID usage code the macro codec uses (src/macros.js). Pure + testable;
// used by the visual macro recorder to turn real keypresses into macro steps.

const MAP = {
  Enter: 0x28,
  Escape: 0x29,
  Backspace: 0x2a,
  Tab: 0x2b,
  Space: 0x2c,
  Minus: 0x2d,
  Equal: 0x2e,
  BracketLeft: 0x2f,
  BracketRight: 0x30,
  Backslash: 0x31,
  Semicolon: 0x33,
  Quote: 0x34,
  Backquote: 0x35,
  Comma: 0x36,
  Period: 0x37,
  Slash: 0x38,
  CapsLock: 0x39,
  PrintScreen: 0x46,
  ScrollLock: 0x47,
  Pause: 0x48,
  Insert: 0x49,
  Home: 0x4a,
  PageUp: 0x4b,
  Delete: 0x4c,
  End: 0x4d,
  PageDown: 0x4e,
  ArrowRight: 0x4f,
  ArrowLeft: 0x50,
  ArrowDown: 0x51,
  ArrowUp: 0x52,
  // Modifiers
  ControlLeft: 0xe0,
  ShiftLeft: 0xe1,
  AltLeft: 0xe2,
  MetaLeft: 0xe3,
  ControlRight: 0xe4,
  ShiftRight: 0xe5,
  AltRight: 0xe6,
  MetaRight: 0xe7,
};

// Letters: KeyA..KeyZ → 0x04..0x1d
for (let i = 0; i < 26; i++) MAP["Key" + String.fromCharCode(65 + i)] = 0x04 + i;
// Digits: Digit1..Digit9 → 0x1e..0x26, Digit0 → 0x27
for (let d = 1; d <= 9; d++) MAP["Digit" + d] = 0x1e + (d - 1);
MAP.Digit0 = 0x27;
// Function keys: F1..F12 → 0x3a..0x45
for (let f = 1; f <= 12; f++) MAP["F" + f] = 0x3a + (f - 1);

export const BROWSER_TO_HID = MAP;

// HID usage for a KeyboardEvent.code, or null if we don't map it.
export function hidFromCode(code) {
  return Object.prototype.hasOwnProperty.call(MAP, code) ? MAP[code] : null;
}

// True for the eight modifier keys (handy for recorder UX).
export function isModifier(code) {
  const v = MAP[code];
  return v != null && v >= 0xe0 && v <= 0xe7;
}
