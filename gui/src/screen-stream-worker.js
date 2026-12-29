// Worker thread that owns the 0xFF1C screen handle and writes frames to the panel.
// node-hid writes are synchronous, so doing them here keeps the Electron main
// process responsive. Latest-wins: a frame posted while one is uploading replaces
// any frame still waiting. Created by ScreenStream (screen-stream.js).
import { parentPort, workerData } from "node:worker_threads";
import { openInterface, setTarget, USAGE } from "./device.js";
import { buildReports, buildFramebuffer } from "./screen.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

setTarget(workerData.target);
const delayMs = workerData.delayMs;
let hid = null;
let pending = null;
let busy = false;
let closed = false;
// METADATA only on the first frame of a handle session: re-sending it makes the
// firmware re-apply its saved lighting (turning the LEDs back on after the
// on-board LED-off button). Follow-up frames render without it.
let needsMetadata = true;

async function drain() {
  busy = true;
  try {
    while (pending && !closed) {
      const rgb = pending;
      pending = null;
      hid ??= openInterface(USAGE.SCREEN);
      const reports = buildReports(buildFramebuffer(rgb), { metadata: needsMetadata });
      needsMetadata = false;
      for (const report of reports) {
        if (closed) return;
        hid.write(Array.from(report));
        if (delayMs > 0) await sleep(delayMs);
      }
    }
  } catch (e) {
    // Reopen + re-init the panel on the next frame after a failed write.
    try {
      hid?.close();
    } catch {
      /* already gone */
    }
    hid = null;
    needsMetadata = true;
    parentPort.postMessage({ type: "error", message: e.message });
  } finally {
    busy = false;
    if (!pending) parentPort.postMessage({ type: "idle" });
  }
}

parentPort.on("message", (msg) => {
  if (msg.type === "frame") {
    pending = new Uint8Array(msg.rgb);
    if (!busy) drain();
  } else if (msg.type === "close") {
    closed = true;
    pending = null;
    try {
      hid?.close();
    } catch {
      /* already gone */
    }
    hid = null;
    parentPort.close();
  }
});
