// Stream frames to the screen for live/dynamic content. Keeps the 0xFF1C handle
// open across frames and serializes uploads with "latest wins": while a frame is
// uploading, only the most recent queued frame is kept, so a fast data source
// never backs up a queue of stale frames.
//
// A full 240x135 frame is ~1177 HID reports; USB HID caps near 1 report/ms, so
// expect ~1-1.5 s per frame. Fine for clocks and game stats (slow-changing),
// not for video. `delayMs` is the inter-report delay (keep it small for streaming).
import { openInterface, USAGE } from "./device.js";
import { buildReports, buildFramebuffer, buildDeltaReports } from "./screen.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ScreenStream {
  // delta:true sends only the chunks that changed vs. the previous frame after
  // the first full frame — far fewer reports when little moves. Unverified on
  // hardware (see buildDeltaReports); set delta:false to force full frames.
  constructor({ delayMs = 1, delta = false } = {}) {
    this.delayMs = delayMs;
    this.delta = delta;
    this.prevFb = null;
    this.hid = null;
    this.busy = false;
    this.pending = null; // latest RGB888 frame waiting to go out
    this.closed = false;
  }

  open() {
    if (!this.hid) this.hid = openInterface(USAGE.SCREEN);
    return this;
  }

  // Queue a 240x135 RGB888 frame. Returns immediately; the newest frame wins.
  push(rgb) {
    if (this.closed) throw new Error("ScreenStream is closed");
    this.pending = rgb;
    if (!this.busy) this.#drain();
  }

  async #drain() {
    this.busy = true;
    try {
      this.open();
      while (this.pending && !this.closed) {
        const rgb = this.pending;
        this.pending = null;
        await this.#upload(rgb);
      }
    } finally {
      this.busy = false;
    }
  }

  async #upload(rgb) {
    const fb = buildFramebuffer(rgb);
    // Delta-encode against the last frame once we have one; a full frame seeds it.
    const reports =
      this.delta && this.prevFb ? buildDeltaReports(this.prevFb, fb) : buildReports(fb);
    this.prevFb = fb;
    for (const report of reports) {
      if (this.closed) return;
      this.hid.write(Array.from(report));
      if (this.delayMs > 0) await sleep(this.delayMs);
    }
  }

  // Wait until no frame is in flight or queued.
  async idle() {
    while (this.busy || this.pending) await sleep(5);
  }

  close() {
    this.closed = true;
    this.pending = null;
    if (this.hid) {
      try {
        this.hid.close();
      } catch {
        /* already gone */
      }
      this.hid = null;
    }
  }
}
