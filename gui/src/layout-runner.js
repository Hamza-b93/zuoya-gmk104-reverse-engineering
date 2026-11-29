// Streams a user-designed layout to the screen on an interval: render schema +
// live snapshot -> SVG -> 180x180 RGB888 -> ScreenStream (delta-encoded). The
// snapshot, rasterizer, stream, and timers are injectable for tests.
import { renderLayout } from "./layout-canvas.js";
import { layoutSnapshot } from "./layout-snapshot.js";
import { svgFrame, renderSvg } from "./render.js";
import { ScreenStream } from "./screen-stream.js";

export class LayoutRunner {
  constructor({ snapshot, rasterize, stream, setInterval: si, clearInterval: ci } = {}) {
    this._snapshot = snapshot ?? layoutSnapshot;
    this._rasterize = rasterize ?? ((svg) => renderSvg(svg));
    this._makeStream = () => stream ?? new ScreenStream({ delayMs: 1, delta: true }).open();
    this._injected = !!stream;
    this._setInterval = si ?? setInterval;
    this._clearInterval = ci ?? clearInterval;
    this.stream = null;
    this.schema = null;
    this.timer = null;
    this.ticks = 0;
    this.lastError = null;
  }

  get status() {
    return { running: this.timer !== null, ticks: this.ticks, lastError: this.lastError };
  }

  async render() {
    const inner = renderLayout(this.schema, this._snapshot());
    const bg = this.schema?.background || "#0b0f17";
    const rgb = await this._rasterize(svgFrame(inner, { background: bg }));
    this.stream.push(rgb);
    this.ticks += 1;
  }

  async tick() {
    try {
      await this.render();
      this.lastError = null;
    } catch (e) {
      this.lastError = e.message;
    }
  }

  start({ schema, intervalMs = 1000 } = {}) {
    if (this.timer) throw new Error("Layout is already running.");
    this.schema = schema;
    this.ticks = 0;
    this.lastError = null;
    this.stream = this._makeStream();
    this.tick();
    this.timer = this._setInterval(() => this.tick(), intervalMs);
    return this.status;
  }

  stop() {
    if (this.timer) this._clearInterval(this.timer);
    this.timer = null;
    if (this.stream && !this._injected) {
      try {
        this.stream.close?.();
      } catch {
        /* ignore */
      }
    }
    this.stream = null;
    return this.status;
  }
}
