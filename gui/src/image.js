// Decode an image file to the 240x135 RGB888 buffer the screen codec expects.
// Pure-ish: file in, raw pixels out. No device I/O. Uses sharp for format + resize.
import sharp from "sharp";
import { SCREEN_WIDTH, SCREEN_HEIGHT, PIXEL_COUNT } from "./screen.js";

// fit: 'cover' fills the screen and crops overflow; 'contain' letterboxes (no crop).
export async function loadImage(path, { fit = "cover", background = "#000000" } = {}) {
  const { data, info } = await sharp(path)
    .resize(SCREEN_WIDTH, SCREEN_HEIGHT, { fit, background })
    .flatten({ background }) // drop alpha onto a solid background (screen has no transparency)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (info.channels !== 3) {
    throw new Error(`expected 3 channels after decode, got ${info.channels}`);
  }
  const expected = PIXEL_COUNT * 3;
  if (data.length !== expected) {
    throw new Error(`expected ${expected} RGB bytes, got ${data.length}`);
  }
  return data; // Buffer of RGB888, row-major, top-left origin
}

// Render the exact 240x135 the screen would show, as a PNG data URL for preview.
// Same resize/flatten as loadImage, so preview === what gets pushed.
export async function previewDataUrl(path, { fit = "cover", background = "#000000" } = {}) {
  const png = await sharp(path)
    .resize(SCREEN_WIDTH, SCREEN_HEIGHT, { fit, background })
    .flatten({ background })
    .png()
    .toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}
