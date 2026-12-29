// VIA "custom lighting" codec for the GMK104's RGB.
//
// VIA exposes lighting through the custom-channel commands (0x07/0x08/0x09),
// each carrying a channel id + a value id. The GMK104's stock firmware answers
// on the QMK RGB-Matrix channel (3); a probe of channels 0-7 found no per-key
// channel, so only these four GLOBAL values are addressable:
//
//   brightness  (0-4 on hardware; higher writes are silently ignored)
//   effect index (firmware-defined mode)
//   effect speed (0-255)  color = [hue, sat]  (each 0-255; value is brightness)
//
// This is exactly what usevia.app's lighting menu drives. Nothing here is
// per-key or ARGB — the firmware does not expose those over VIA.
import { openInterface, USAGE } from "./device.js";
import { transact } from "./via.js";

// VIA custom-lighting command ids.
const CUSTOM_SET_VALUE = 0x07;
const CUSTOM_GET_VALUE = 0x08;
const CUSTOM_SAVE = 0x09;

// Channel id: QMK RGB Matrix. (See file header for why this one.)
export const RGB_MATRIX_CHANNEL = 3;

// Value ids within the RGB-Matrix channel.
export const LIGHT_VALUE = {
  brightness: 1,
  effect: 2,
  speed: 3,
  color: 4, // 2 bytes: [hue, sat]
};

// The firmware's effect menu, verbatim from ZUOYA-GMK104-USB.json
// (menus → Lighting → Backlight → Effect). These are NOT QMK RGB-Matrix's
// conventional indices: 1 is WAVE, not Solid! `key` matches the JSON label.
//
// Reverse-engineered from the stock Windows tool's DefaultData/default_light.json:
// mode 6 is `light_mode_static_text` = "Normal" / 常亮 — i.e. STATIC (solid) mode.
// On hardware (2026-12-30) mode 6 with saturation 0 is steady white, but with
// sat > 0 it shows a steady multi-colour palette; changing VIA hue/sat does not
// collapse it to one hue. The stock app also has MultiColor / 7ColorFlags and
// per-key LightColorInfo buffers (vendor protocol) that VIA's channel-3 color
// value doesn't expose. So the solid mode exists in firmware, but VIA-only
// colour control can't select a single colour for it; one of the other modes
// may animate without it.
export const LIGHTING_EFFECTS = [
  { id: 0, key: "OFF_MODE", name: "Off" },
  { id: 1, key: "WAVE_MODE", name: "Wave" },
  { id: 2, key: "COLOUR_CLOUD_MODE", name: "Colour cloud" },
  { id: 3, key: "VORTEX_MODE", name: "Vortex" },
  { id: 4, key: "MIX_COLOUR_MODE", name: "Mix colour (uniform, cycles)" },
  { id: 5, key: "BREATHE_MODE", name: "Breathe (gradient)" },
  { id: 6, key: "LIGHT_MODE", name: "Static (Normal)" },
  { id: 7, key: "SLOWLY_OFF_MODE", name: "Slowly off" },
  { id: 8, key: "STONE_MODE", name: "Stone" },
  { id: 9, key: "LASER_MODE", name: "Laser" },
  { id: 10, key: "STARRY_MODE", name: "Starry" },
  { id: 11, key: "FLOWERS_OPEN_MODE", name: "Flowers open" },
  { id: 12, key: "TRAVERSE_MODE", name: "Traverse" },
  { id: 13, key: "WAVE_BAR_MODE", name: "Wave bar" },
  { id: 14, key: "METEOR_MODE", name: "Meteor" },
  { id: 15, key: "RAIN_MODE", name: "Rain" },
  { id: 16, key: "SCAN_MODE", name: "Scan" },
  { id: 17, key: "TRIGGER_COLOUR_MODE", name: "Trigger colour" },
  { id: 18, key: "CENTER_SPREAD_MODE", name: "Centre spread" },
];

export const BREATHE_EFFECT = 5; // BREATHE_MODE — gradient pulse
export const STATIC_EFFECT = 6; // LIGHT_MODE — steady multi-colour pattern

const clampByte = (n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0)));
export const BRIGHTNESS_MAX = 4;
const clampBrightness = (n) => Math.max(0, Math.min(BRIGHTNESS_MAX, Math.round(Number(n) || 0)));

// Read `n` data bytes of one value. Reply layout: [cmd, channel, valueId, ...data].
function getValue(dev, valueId, n = 1) {
  const r = transact(dev, CUSTOM_GET_VALUE, [RGB_MATRIX_CHANNEL, valueId]);
  return [...r.subarray(3, 3 + n)];
}

function setValue(dev, valueId, data) {
  transact(dev, CUSTOM_SET_VALUE, [RGB_MATRIX_CHANNEL, valueId, ...data]);
}

// Read the full global lighting state from the keyboard.
export function getLighting(dev) {
  const [brightness] = getValue(dev, LIGHT_VALUE.brightness);
  const [effect] = getValue(dev, LIGHT_VALUE.effect);
  const [speed] = getValue(dev, LIGHT_VALUE.speed);
  const [hue, sat] = getValue(dev, LIGHT_VALUE.color, 2);
  return { brightness, effect, speed, hue, sat };
}

// Apply any subset of {brightness, effect, speed, hue, sat}. Unspecified fields
// are left untouched. Values are clamped to 0-255. Returns the fields written.
export function setLighting(dev, patch = {}) {
  const written = [];
  if (patch.brightness != null) {
    setValue(dev, LIGHT_VALUE.brightness, [clampBrightness(patch.brightness)]);
    written.push("brightness");
  }
  if (patch.effect != null) {
    setValue(dev, LIGHT_VALUE.effect, [clampByte(patch.effect)]);
    written.push("effect");
  }
  if (patch.speed != null) {
    setValue(dev, LIGHT_VALUE.speed, [clampByte(patch.speed)]);
    written.push("speed");
  }
  if (patch.hue != null || patch.sat != null) {
    // Color is a single 2-byte value; read the current pair to fill any gap.
    let { hue, sat } = patch;
    if (hue == null || sat == null) {
      const [curHue, curSat] = getValue(dev, LIGHT_VALUE.color, 2);
      hue = hue ?? curHue;
      sat = sat ?? curSat;
    }
    setValue(dev, LIGHT_VALUE.color, [clampByte(hue), clampByte(sat)]);
    written.push("color");
  }
  return written;
}

// Persist the current lighting to the keyboard's flash (survives a replug).
export function saveLighting(dev) {
  transact(dev, CUSTOM_SAVE, [RGB_MATRIX_CHANNEL]);
}

// Convenience: open the VIA interface, run fn(dev), always close.
export function withLighting(fn) {
  const dev = openInterface(USAGE.VIA);
  try {
    return fn(dev);
  } finally {
    dev.close();
  }
}
