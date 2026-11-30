// Decode an animated GIF (or any image) into a list of 240x135 RGB888 frames
// with per-frame delays, so GifPlayer can stream them to the screen on a loop.
// The screen has no animation of its own — everything is host-driven — so an
// animated GIF is just a timed sequence of still frames we keep pushing.
//
// decodeGifFrames() uses sharp (trusted); the frame count and per-frame timing
// come straight from the GIF. clampDelay() is pure and unit-tested.
import sharp from "sharp";
import { SCREEN_WIDTH as W, SCREEN_HEIGHT as H, PIXEL_COUNT } from "./screen.js";

const MIN_DELAY_MS = 30; // guard against 0ms "as fast as possible" GIFs
const DEFAULT_DELAY_MS = 100;

// Normalize one raw GIF delay (ms) to something the screen can actually keep up
// with. 0 / missing → a sensible default; everything else floored at MIN_DELAY.
export function clampDelay(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_DELAY_MS;
  return Math.max(MIN_DELAY_MS, Math.round(n));
}

// Decode a GIF/image file into { frames: [{ rgb, delayMs }], count, animated }.
// Each `rgb` is a PIXEL_COUNT*3 RGB888 Buffer (same format as loadImage).
export async function decodeGifFrames(path, { fit = "cover", background = "#000000" } = {}) {
  const meta = await sharp(path, { animated: true }).metadata();
  const pages = meta.pages && meta.pages > 1 ? meta.pages : 1;
  const delays = Array.isArray(meta.delay) ? meta.delay : [];

  const frames = [];
  for (let i = 0; i < pages; i++) {
    // Pull one page at a time and render it exactly like a still screen image.
    const data = await sharp(path, { page: i })
      .resize(W, H, { fit, background })
      .flatten({ background })
      .removeAlpha()
      .raw()
      .toBuffer();
    const expected = PIXEL_COUNT * 3;
    if (data.length !== expected) {
      throw new Error(`frame ${i}: expected ${expected} RGB bytes, got ${data.length}`);
    }
    frames.push({ rgb: data, delayMs: clampDelay(delays[i]) });
  }
  return { frames, count: frames.length, animated: frames.length > 1 };
}
