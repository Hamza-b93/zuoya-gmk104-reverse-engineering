// Streams decoded GIF frames to the screen on a loop, honoring each frame's
// delay. Uses a ScreenStream (latest-wins) to push frames; the loop is driven by
// setTimeout so a slow frame can't pile up. The stream and clock are injectable
// for tests.
import { decodeGifFrames } from "./gif.js";
import { ScreenStream } from "./screen-stream.js";

export class GifPlayer {
  constructor({ stream, setTimeout: st, clearTimeout: ct } = {}) {
    this._injected = !!stream;
    this._makeStream = () => stream ?? new ScreenStream({ delayMs: 1, delta: true });
    this._setTimeout = st ?? setTimeout;
    this._clearTimeout = ct ?? clearTimeout;
    this.stream = null;
    this.frames = [];
    this.timer = null;
    this.index = 0;
    this.loops = 0;
    this.path = null;
  }

  get status() {
    return {
      running: this.timer !== null,
      path: this.path,
      frame: this.index,
      count: this.frames.length,
      loops: this.loops,
    };
  }

  // Decode `path` and start looping it to the screen. Returns frame info.
  async start(path, opts = {}) {
    this.stop();
    const { frames, animated, count } = await decodeGifFrames(path, opts);
    if (!frames.length) throw new Error("No frames decoded.");
    this.frames = frames;
    this.path = path;
    this.index = 0;
    this.loops = 0;
    this.stream = this._makeStream();
    this._run();
    return { count, animated };
  }

  _run() {
    const frame = this.frames[this.index];
    this.stream.push(frame.rgb);
    // Schedule the next frame; wrap and count loops.
    this.timer = this._setTimeout(() => {
      this.index += 1;
      if (this.index >= this.frames.length) {
        this.index = 0;
        this.loops += 1;
      }
      // A single-frame "GIF" is just a still: push once, then stop the timer.
      if (this.frames.length === 1) {
        this.timer = null;
        return;
      }
      this._run();
    }, frame.delayMs);
  }

  stop() {
    if (this.timer) this._clearTimeout(this.timer);
    this.timer = null;
    if (this.stream && !this._injected) {
      try {
        this.stream.close?.();
      } catch {
        /* ignore */
      }
    }
    this.stream = null;
    this.path = null;
    return this.status;
  }
}
