// Polls the clock and applies the active lighting slot (light-schedule.js).
// De-duped so a slot's patch is written once when it becomes active, not every
// poll. Clock, lighting apply, and timers are injectable for tests.
import { activeSlot } from "./light-schedule.js";
import { setLighting } from "./lighting.js";
import { openInterface, USAGE } from "./device.js";

const MAX_LINES = 200;
const DEFAULT_INTERVAL_MS = 30000;

export class LightScheduleRunner {
  constructor({ open, apply, now, setInterval: si, clearInterval: ci } = {}) {
    this._open = open ?? (() => openInterface(USAGE.VIA));
    this._apply = apply ?? setLighting;
    this._now = now ?? (() => new Date());
    this._setInterval = si ?? setInterval;
    this._clearInterval = ci ?? clearInterval;
    this.timer = null;
    this.dev = null;
    this.slots = [];
    this.activeIndex = null; // last applied slot index
    this.lines = [];
    this.seq = 0;
  }

  get status() {
    return { running: this.timer !== null, activeIndex: this.activeIndex, seq: this.seq };
  }

  log(text) {
    this.seq += 1;
    this.lines.push({ seq: this.seq, text });
    if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES);
  }

  ensureDev() {
    if (!this.dev) this.dev = this._open();
    return this.dev;
  }

  tick() {
    const slot = activeSlot(this.slots, this._now());
    if (!slot || slot.i === this.activeIndex) return;
    try {
      this._apply(this.ensureDev(), slot.patch);
      this.activeIndex = slot.i;
      this.log(`applied slot ${slot.time}`);
    } catch (e) {
      this.log(`apply failed (will reopen): ${e.message}`);
      try {
        this.dev?.close();
      } catch {
        /* ignore */
      }
      this.dev = null;
    }
  }

  start({ slots = [], intervalMs = DEFAULT_INTERVAL_MS } = {}) {
    if (this.timer) throw new Error("Lighting schedule is already running.");
    this.slots = slots;
    this.activeIndex = null;
    this.log(`schedule running (${slots.length} slots)`);
    this.tick(); // apply immediately
    this.timer = this._setInterval(() => this.tick(), intervalMs);
    return this.status;
  }

  stop() {
    if (this.timer) this._clearInterval(this.timer);
    this.timer = null;
    try {
      this.dev?.close();
    } catch {
      /* ignore */
    }
    this.dev = null;
    this.log("stopped");
    return this.status;
  }

  read(since = 0) {
    return { ...this.status, lines: this.lines.filter((l) => l.seq > since) };
  }
}
