// Drives screen widgets onto the panel: renders the active widget on its
// interval and streams frames (ScreenStream drops stale frames, so a slow panel
// never backs up). Optional rotation cycles through widgets every rotateMs.
import { ScreenStream } from "./screen-stream.js";
import { getWidget, listWidgets, renderWidget } from "./widgets.js";

export class WidgetRunner {
  // `statusBar` is an optional callback returning the current keyboard status to
  // overlay (or null for none); called each tick so the bar reflects live state.
  constructor({ statusBar } = {}) {
    this.stream = null;
    this.timer = null;
    this.rotateTimer = null;
    this.activeId = null;
    this.rotate = false;
    this.statusBar = statusBar ?? null;
  }

  get status() {
    return { running: this.timer != null, active: this.activeId, rotate: this.rotate };
  }

  async #tick() {
    if (!this.activeId) return;
    try {
      this.stream.push(await renderWidget(this.activeId, { statusBar: this.statusBar?.() }));
    } catch (e) {
      this.onError?.(e);
    }
  }

  #schedule() {
    clearInterval(this.timer);
    const w = getWidget(this.activeId);
    const interval = w?.defaultIntervalMs ?? 1000;
    this.#tick(); // render immediately
    this.timer = setInterval(() => this.#tick(), interval);
  }

  // Switch the active widget, firing the optional onStop/onStart lifecycle hooks
  // (a widget like Notifications uses these to run a background listener only
  // while it's actually on screen — rendering itself stays side-effect free).
  #setActive(id) {
    if (this.activeId === id) return this.#schedule();
    getWidget(this.activeId)?.onStop?.();
    this.activeId = id;
    getWidget(id)?.onStart?.();
    this.#schedule();
  }

  // Start a single widget (id) or rotation (id='rotate'). rotateMs: cycle period.
  start(id, { rotateMs = 8000 } = {}) {
    this.stop();
    this.stream = new ScreenStream({ delayMs: 1, delta: true }).open();
    this.rotate = id === "rotate";
    if (this.rotate) {
      const ids = listWidgets().map((w) => w.id);
      let i = 0;
      this.#setActive(ids[0]);
      this.rotateTimer = setInterval(() => {
        i = (i + 1) % ids.length;
        this.#setActive(ids[i]);
      }, rotateMs);
    } else {
      if (!getWidget(id)) throw new Error(`unknown widget "${id}"`);
      this.#setActive(id);
    }
    return this.status;
  }

  stop() {
    clearInterval(this.timer);
    clearInterval(this.rotateTimer);
    this.timer = this.rotateTimer = null;
    this.rotate = false;
    getWidget(this.activeId)?.onStop?.();
    this.activeId = null;
    if (this.stream) {
      this.stream.close();
      this.stream = null;
    }
    return this.status;
  }
}
