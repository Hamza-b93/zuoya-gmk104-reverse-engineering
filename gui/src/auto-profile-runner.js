// Polls for the running game and applies the mapped profile. Keeps a bounded,
// sequence-numbered log so the GUI can poll with read(since), like the other
// runners. Detection, profile application, and the clock are injectable so tests
// drive it without a real system, device, or timers.
import { detectNowPlaying } from "./providers/nowplaying.js";
import { pickAutoProfile, gameKeyOf } from "./auto-profile.js";

const MAX_LINES = 200;
const DEFAULT_INTERVAL_MS = 5000;

export class AutoProfileRunner {
  constructor({ detect, apply, setInterval: si, clearInterval: ci } = {}) {
    this._detect = detect ?? detectNowPlaying;
    this._apply = apply; // async (file) => applied; required at start()
    this._setInterval = si ?? setInterval;
    this._clearInterval = ci ?? clearInterval;
    this.timer = null;
    this.mapping = {};
    this.current = null; // { key, file } last applied
    this.detected = null; // last detection {id, name}
    this.lines = [];
    this.seq = 0;
  }

  get status() {
    return {
      running: this.timer !== null,
      current: this.current,
      detected: this.detected,
      seq: this.seq,
    };
  }

  log(text) {
    this.seq += 1;
    this.lines.push({ seq: this.seq, text });
    if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES);
  }

  // One poll: detect, decide, maybe apply. Returns the applied decision or null.
  async tick() {
    let detection;
    try {
      detection = await this._detect();
    } catch (e) {
      this.log(`detect failed: ${e.message}`);
      return null;
    }
    this.detected = detection ? { id: detection.id ?? null, name: detection.name ?? null } : null;
    const next = pickAutoProfile(detection, this.mapping, { current: this.current });
    if (!next) return null;
    try {
      await this._apply(next.file);
      this.current = { key: next.key, file: next.file };
      this.log(`applied "${next.file}" for ${next.name}`);
      return next;
    } catch (e) {
      this.log(`apply "${next.file}" failed: ${e.message}`);
      return null;
    }
  }

  start({ mapping = {}, intervalMs = DEFAULT_INTERVAL_MS } = {}) {
    if (!this._apply) throw new Error("AutoProfileRunner needs an apply function.");
    if (this.timer) throw new Error("Auto-profile is already running.");
    this.mapping = mapping;
    this.current = null;
    this.log(`watching for games every ${Math.round(intervalMs / 1000)}s`);
    // Run once immediately, then on the interval.
    this.tick();
    this.timer = this._setInterval(() => this.tick(), intervalMs);
    return this.status;
  }

  stop() {
    if (this.timer) this._clearInterval(this.timer);
    this.timer = null;
    this.log("stopped");
    return this.status;
  }

  read(since = 0) {
    return { ...this.status, lines: this.lines.filter((l) => l.seq > since) };
  }
}

export { gameKeyOf };
