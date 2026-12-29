// Measure how fast full-screen frames upload to the GMK104 panel over 0xFF1C.
// Each run sends `frames` distinct solid frames and reports wall time per frame.
// Run: node screen-benchmark.js [--delay ms] [--frames n]
import { openInterface, USAGE } from "./src/device.js";
import { buildFramebuffer, buildReports, SCREEN_HEIGHT, SCREEN_WIDTH } from "./src/screen.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function argValue(name, fallback) {
  const i = process.argv.indexOf(name);
  if (i === -1) return fallback;
  const n = Number(process.argv[i + 1]);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

const delayMs = argValue("--delay", 1);
const frames = Math.max(1, Math.floor(argValue("--frames", 3)));

function solid(r, g, b) {
  const rgb = new Uint8Array(SCREEN_WIDTH * SCREEN_HEIGHT * 3);
  for (let p = 0; p < rgb.length; p += 3) {
    rgb[p] = r;
    rgb[p + 1] = g;
    rgb[p + 2] = b;
  }
  return rgb;
}

const palette = [
  [18, 24, 38],
  [46, 20, 30],
  [20, 42, 32],
  [40, 36, 18],
];

let hid;
try {
  hid = openInterface(USAGE.SCREEN);
  let total = 0;
  let reports = 0;
  for (let i = 0; i < frames; i++) {
    const t0 = performance.now();
    const seq = buildReports(buildFramebuffer(solid(...palette[i % palette.length])));
    if (i === 0) reports = seq.length;
    for (const report of seq) {
      hid.write(Array.from(report));
      if (delayMs > 0) await sleep(delayMs);
    }
    const ms = performance.now() - t0;
    total += ms;
    console.log(`frame ${i + 1}/${frames}: ${ms.toFixed(0)} ms`);
  }
  const perFrame = total / frames;
  console.log(
    `\ndelay=${delayMs}ms  reports/frame=${reports}  ` +
      `avg=${perFrame.toFixed(0)} ms/frame  ` +
      `effective=${(perFrame / reports).toFixed(2)} ms/report  ` +
      `max sustained=${(1000 / perFrame).toFixed(2)} fps`
  );
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  hid?.close();
}
