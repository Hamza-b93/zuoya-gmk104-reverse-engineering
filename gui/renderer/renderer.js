// Renderer: UI only. All device work goes through window.zuoya (preload bridge).
const $ = (id) => document.getElementById(id);

function setStatus(el, text, kind) {
  el.textContent = text;
  el.className = "status" + (kind ? " " + kind : "");
}

async function withBusy(btn, fn) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Working…";
  try {
    return await fn();
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

// ---------- tabs ----------
document.querySelectorAll(".tab").forEach((tab) =>
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
    const view = tab.dataset.view;
    document
      .querySelectorAll(".view")
      .forEach((v) => v.classList.toggle("active", v.id === `view-${view}`));
    if (view === "keymap") ensureLayout();
    if (view === "macros") ensureMacros();
    if (view === "kanata") ensureKanata();
    if (view === "lighting") {
      ensureLighting();
      ensureGameLight();
      ensureSchedule();
    } else {
      stopLightAnim();
      stopGamePoll();
      stopSchedPoll();
    }
    if (view === "profiles") {
      ensureProfiles();
      ensureAutoProfile();
    } else {
      stopApPoll();
    }
    if (view === "widgets") {
      ensureWidgets();
      ensureLayoutEditor();
    } else {
      stopLayoutPoll();
    }
  })
);

// ---------- Device detect ----------
const USAGE_TAG = { "0xff60": "VIA", "0xff1c": "SCREEN", "0xffef": "OTA" };

// `quiet` skips the "not found" error, used by auto-detect at startup and hotplug.
async function detectDevices({ quiet = false } = {}) {
  const list = $("device-list");
  list.innerHTML = "";
  const res = await window.zuoya.listDevices();
  if (!res.ok) return setStatus($("device-status"), res.error, "err");
  const ifaces = res.data;
  if (ifaces.length === 0) {
    if (quiet) return;
    return setStatus(
      $("device-status"),
      "No GMK104 found — plug in (wired) and check /dev/hidraw* permissions.",
      "err"
    );
  }
  setStatus($("device-status"), `Found ${ifaces.length} interface(s).`, "ok");
  for (const d of ifaces) {
    const tag = USAGE_TAG[d.usagePage] ?? "";
    const li = document.createElement("li");
    li.innerHTML = `<span class="tag">${tag || "·"}</span> ${d.usagePage ?? "?"} <span class="muted">${d.product ?? ""} (${d.productId})</span>`;
    list.appendChild(li);
  }
}

$("btn-detect").addEventListener("click", () => withBusy($("btn-detect"), detectDevices));

// Poll the connection so plugging/unplugging updates the header badge and the
// device list without clicking Detect. Polls are cheap (HID enumeration only).
const connection = { key: null, locked: false, reason: "" };

function applyConfigLock() {
  const locked = connection.locked;
  const reason = connection.reason || "";
  const banner = $("wired-lock-banner");
  banner.classList.toggle("hidden", !locked);
  banner.textContent = locked ? reason : "";

  document.querySelectorAll(".tab[data-wired]").forEach((tab) => {
    tab.classList.toggle("locked", locked);
    tab.title = locked ? reason : "";
    tab.setAttribute("aria-disabled", locked ? "true" : "false");
  });

  document.querySelectorAll("[data-wired-view], [data-wired-section]").forEach((el) => {
    el.classList.toggle("wired-locked", locked);
    el.inert = locked;
    let note = el.querySelector(":scope > .wired-lock-note");
    if (!note) {
      note = document.createElement("div");
      note.className = "wired-lock-note";
      el.prepend(note);
    }
    note.hidden = !locked;
    note.textContent = locked ? reason : "";
  });

  if (locked && macroRec.on) stopRecording();
}

function wiredLockedNotice(statusId) {
  if (!connection.locked) return false;
  setStatus($(statusId), connection.reason, "err");
  return true;
}

function renderConnection(st) {
  const badge = $("conn-badge");
  badge.textContent = st.connected ? `● ${st.mode ?? "connected"}` : "○ not connected";
  badge.className = "conn-badge" + (st.connected ? " ok" : "");
  badge.title = st.connected
    ? `VIA ${st.via ? "✓" : "✗"} · screen ${st.screen ? "✓" : "✗"} · OTA ${st.ota ? "✓" : "✗"}` +
      (st.configLocked ? " · configuration locked (wired USB required)" : "")
    : "Plug in the keyboard (wired or 2.4G dongle)";
  connection.locked = !!st.configLocked;
  connection.reason = st.configLockReason ?? "";
  applyConfigLock();
}

async function pollConnection() {
  const res = await window.zuoya.deviceStatus();
  if (!res.ok) return;
  renderConnection(res.data);
  if (res.data.key !== connection.key) {
    connection.key = res.data.key;
    detectDevices({ quiet: true });
    // The main process re-detects the board on hotplug; mirror it in the UI.
    window.zuoya.boardStatus().then((r) => {
      if (r.ok) showBoard(r.data);
    });
  }
}

pollConnection();
setInterval(pollConnection, 2000);

// ---------- Active keyboard (GMK104 or a loaded VIA definition) ----------
// A loaded VIA board is keymap-only, so GMK-only views and controls are hidden.
let boardId = null;

function showBoard(board) {
  const changed = board.id !== boardId;
  boardId = board.id;
  const ids = [board.vendorId, ...(board.productIds ?? [])].filter(Boolean).join(":");
  const note = board.unsupported
    ? ` (${ids}) · unsupported — run "npm run doctor" or “Load keyboard…”`
    : board.gmk
      ? ""
      : " · keymap only (screen, lighting, widgets off)";
  setStatus($("board-status"), `Keyboard: ${board.name}${note}`, board.unsupported ? "err" : "");
  document.querySelectorAll("[data-gmk-only]").forEach((el) => {
    el.style.display = board.gmk ? "" : "none";
  });
  if (!board.gmk && document.querySelector(".tab.active")?.hasAttribute("data-gmk-only")) {
    document.querySelector('.tab[data-view="device"]').click();
  }
  if (changed) {
    state.layout = null; // the keymap layout comes from the new definition
    state.layerCount = 1;
    if (document.querySelector(".tab.active")?.dataset.view === "keymap") ensureLayout();
  }
}

$("btn-board-load").addEventListener("click", () =>
  withBusy($("btn-board-load"), async () => {
    const res = await window.zuoya.boardLoad();
    if (!res.ok) return setStatus($("board-status"), res.error, "err");
    if (!res.data.canceled) showBoard(res.data.board);
  })
);

$("btn-board-reset").addEventListener("click", () =>
  withBusy($("btn-board-reset"), async () => {
    const res = await window.zuoya.boardReset();
    if (!res.ok) return setStatus($("board-status"), res.error, "err");
    showBoard(res.data);
  })
);

window.zuoya.boardStatus().then((res) => {
  if (res.ok) showBoard(res.data);
});

// ---------- Screen upload (pick/drop → preview → push) ----------
const screen = { path: null, name: "" };

const isGif = (p) => /\.gif$/i.test(p || "");

function showGifControls(on) {
  for (const id of ["btn-gif-play", "btn-gif-stop"]) {
    $(id).hidden = !on;
  }
  $("btn-gif-play").disabled = !on;
  $("btn-push").hidden = on; // a GIF streams; it isn't flashed as a still
}

async function loadPreview(path, name) {
  screen.path = path;
  screen.name = name || path.split(/[\\/]/).pop();
  const img = $("preview");
  if (isGif(path)) {
    // Native animated preview: the browser plays the GIF itself.
    const res = await window.zuoya.gifDataUrl(path);
    if (!res.ok) return setStatus($("screen-status"), res.error, "err");
    img.src = res.data.dataUrl;
    img.hidden = false;
    $("preview-placeholder").hidden = true;
    showGifControls(true);
    setStatus($("screen-status"), `Ready: ${screen.name} — press “Play GIF” to stream it.`);
    return;
  }
  showGifControls(false);
  const res = await window.zuoya.screenPreview({ path, fit: $("fit").value });
  if (!res.ok) {
    $("btn-push").disabled = true;
    return setStatus($("screen-status"), res.error, "err");
  }
  img.src = res.data;
  img.hidden = false;
  $("preview-placeholder").hidden = true;
  $("btn-push").disabled = false;
  setStatus($("screen-status"), `Ready: ${screen.name} — press “Push to screen”.`);
}

$("btn-gif-play").addEventListener("click", () =>
  withBusy($("btn-gif-play"), async () => {
    if (!screen.path) return;
    const res = await window.zuoya.gifPlay(screen.path, $("fit").value);
    if (!res.ok) return setStatus($("screen-status"), res.error, "err");
    $("btn-gif-stop").disabled = false;
    setStatus(
      $("screen-status"),
      res.data.animated
        ? `Streaming ${screen.name} (${res.data.count} frames) to the screen.`
        : `Showing ${screen.name} (single frame).`,
      "ok"
    );
  })
);

$("btn-gif-stop").addEventListener("click", () =>
  withBusy($("btn-gif-stop"), async () => {
    await window.zuoya.gifStop();
    $("btn-gif-stop").disabled = true;
    setStatus($("screen-status"), "Stopped the GIF.", "ok");
  })
);

$("btn-pick").addEventListener("click", () =>
  withBusy($("btn-pick"), async () => {
    const res = await window.zuoya.pickFile();
    if (!res.ok) return setStatus($("screen-status"), res.error, "err");
    if (res.data.canceled) return;
    await loadPreview(res.data.path);
  })
);

// Re-render the preview when the fit changes (if an image is loaded).
$("fit").addEventListener("change", () => {
  if (screen.path) loadPreview(screen.path, screen.name);
});

$("btn-push").addEventListener("click", () =>
  withBusy($("btn-push"), async () => {
    if (!screen.path) return;
    setStatus($("screen-status"), `Pushing ${screen.name}…`);
    const res = await window.zuoya.uploadPath({ path: screen.path, fit: $("fit").value });
    if (!res.ok) return setStatus($("screen-status"), res.error, "err");
    setStatus(
      $("screen-status"),
      `Pushed ${res.data.name} — ${res.data.reports} reports sent.`,
      "ok"
    );
  })
);

// Drag and drop onto the dropzone.
const dropzone = $("dropzone");
["dragenter", "dragover"].forEach((e) =>
  dropzone.addEventListener(e, (ev) => {
    ev.preventDefault();
    dropzone.classList.add("dragging");
  })
);
["dragleave", "drop"].forEach((e) =>
  dropzone.addEventListener(e, (ev) => {
    ev.preventDefault();
    if (e === "dragleave" && dropzone.contains(ev.relatedTarget)) return;
    dropzone.classList.remove("dragging");
  })
);
dropzone.addEventListener("drop", async (ev) => {
  const file = ev.dataTransfer?.files?.[0];
  if (!file) return;
  if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name)) {
    return setStatus($("screen-status"), "That doesn’t look like an image file.", "err");
  }
  const path = window.zuoya.pathForFile(file);
  if (!path)
    return setStatus($("screen-status"), "Could not resolve the dropped file path.", "err");
  await loadPreview(path, file.name);
});

// ---------- Keymap editor ----------
const UNIT = 40; // px per 1u keycap
const state = {
  layout: null, // { rows, cols, width, height, keys, palette }
  labelFor: (code) => `0x${code.toString(16).padStart(4, "0")}`,
  keycodes: null, // flat layer-major array from the device
  layerCount: 1,
  layer: 0,
  selected: null, // { row, col, el }
};

// Build a code -> label map from the palette and full keycode name table.
function buildLabelMap(palette, labels = {}) {
  const map = new Map();
  for (const [code, label] of Object.entries(labels)) map.set(Number(code), label);
  for (const group of palette) for (const { code, label } of group.items) map.set(code, label);
  return (code) => map.get(code) ?? `0x${code.toString(16).padStart(4, "0")}`;
}

// code -> keycode-group name, for the "Color by type" layer visualizer.
function buildGroupMap(palette) {
  const map = new Map();
  for (const group of palette) for (const { code } of group.items) map.set(code, group.group);
  return (code) => map.get(code) ?? null;
}

async function ensureLayout() {
  if (state.layout) return true;
  const res = await window.zuoya.keymapLayout();
  if (!res.ok) {
    setStatus($("keymap-status"), res.error, "err");
    return false;
  }
  state.layout = res.data;
  state.labelFor = buildLabelMap(res.data.palette, res.data.labels);
  state.groupFor = buildGroupMap(res.data.palette);
  buildVizLegend(res.data.palette);
  renderLayerTabs();
  renderKeyboard();
  renderPicker();
  return true;
}

function renderLayerTabs() {
  const host = $("layer-tabs");
  host.innerHTML = "";
  for (let i = 0; i < state.layerCount; i++) {
    const b = document.createElement("button");
    b.className = "layer-tab" + (i === state.layer ? " active" : "");
    b.textContent = `L${i}`;
    b.addEventListener("click", () => {
      state.layer = i;
      clearSelection();
      renderLayerTabs();
      paintKeycaps();
    });
    host.appendChild(b);
  }
}

function renderKeyboard() {
  const board = $("keyboard");
  const { width, height, keys } = state.layout;
  board.style.width = `${width * UNIT}px`;
  board.style.height = `${height * UNIT}px`;
  board.innerHTML = "";
  for (const k of keys) {
    const el = document.createElement("div");
    el.className = "cap";
    el.style.left = `${k.x * UNIT}px`;
    el.style.top = `${k.y * UNIT}px`;
    el.style.width = `${k.w * UNIT - 4}px`;
    el.style.height = `${k.h * UNIT - 4}px`;
    el.dataset.row = k.row;
    el.dataset.col = k.col;
    el.innerHTML = `<span class="cap-label">·</span><span class="cap-mx">${k.row},${k.col}</span>`;
    el.addEventListener("click", () => selectKey(k.row, k.col, el));
    board.appendChild(el);
  }
  populateEncoder();
  paintKeycaps();
}

// Encoder press lives on fixed matrix cell 5,7 and is remappable. Rotation is
// firmware-fixed Consumer Volume Up/Down on stock V01.11 (hardware-verified), so
// cells 5,4/5,6 are placeholders and are not exposed as editable bindings.
const ENCODER_KEYS = [{ id: "enc-press", row: 5, col: 7 }];

function populateEncoder() {
  for (const { id } of ENCODER_KEYS) {
    const sel = $(id);
    if (sel.options.length) continue;
    let html = '<option value="">—</option>';
    for (const group of state.layout.palette) {
      html += `<optgroup label="${group.group}">`;
      for (const it of group.items) html += `<option value="${it.code}">${it.label}</option>`;
      html += "</optgroup>";
    }
    sel.innerHTML = html;
  }
}

function paintEncoder() {
  for (const { id, row, col } of ENCODER_KEYS) {
    const sel = $(id);
    const code = codeAt(row, col);
    if (code == null) {
      sel.value = "";
      continue;
    }
    // Show a binding that isn't in the palette as its own option.
    if (![...sel.options].some((o) => o.value === String(code))) {
      const opt = document.createElement("option");
      opt.value = String(code);
      opt.textContent = state.labelFor(code);
      sel.appendChild(opt);
    }
    sel.value = String(code);
  }
}

for (const { id, row, col } of ENCODER_KEYS) {
  $(id).addEventListener("change", (e) => {
    if (e.target.value !== "") writeKey(row, col, Number(e.target.value));
  });
}

// Flat index into the keycodes array for the current layer.
function codeAt(row, col) {
  if (!state.keycodes) return null;
  const { rows, cols } = state.layout;
  return state.keycodes[state.layer * rows * cols + row * cols + col] ?? null;
}

function paintKeycaps() {
  // Iterate the DOM (not the matrix) so layout-option duplicates both repaint.
  $("keyboard")
    .querySelectorAll(".cap")
    .forEach((el) => {
      const code = codeAt(Number(el.dataset.row), Number(el.dataset.col));
      el.querySelector(".cap-label").textContent = code == null ? "·" : state.labelFor(code);
      el.classList.toggle("unread", code == null);
      // Tag with keycode category for the "Color by type" visualizer.
      const group = code == null ? null : (state.groupFor?.(code) ?? null);
      if (group) el.dataset.group = group;
      else delete el.dataset.group;
      el.classList.toggle("viz-none", code === 0x00); // KC_NO
    });
  paintEncoder();
}

// Build the color legend for the layer visualizer from the palette groups.
const VIZ_GROUPS = [
  "Letters",
  "Numbers",
  "Function",
  "Modifiers",
  "Editing",
  "Navigation",
  "Punctuation",
  "Media",
  "System & Web",
  "Edit actions",
  "Layers",
  "Macros",
];
function buildVizLegend(palette) {
  const present = new Set(palette.map((g) => g.group));
  $("viz-legend").innerHTML = VIZ_GROUPS.filter((g) => present.has(g))
    .map((g) => `<span class="viz-chip" data-group="${g}">${g}</span>`)
    .join("");
}

$("keymap-viz").addEventListener("change", (e) => {
  $("keyboard").classList.toggle("viz", e.target.checked);
  $("viz-legend").hidden = !e.target.checked;
});

function clearSelection() {
  if (state.selected?.el) state.selected.el.classList.remove("selected");
  state.selected = null;
  $("picker-card").classList.add("hidden");
}

function selectKey(row, col, el) {
  if (state.selected?.el) state.selected.el.classList.remove("selected");
  state.selected = { row, col, el };
  el.classList.add("selected");
  $("picker-target").textContent = `L${state.layer} · ${row},${col}`;
  $("picker-card").classList.remove("hidden");
}

let pickerQuery = "";

// Match a palette key by label (case-insensitive) or by hex code. A query
// like "0x29" or "29" matches the hex digits; "ctrl" matches "LCtrl".
function pickerMatches(item, query) {
  if (!query) return true;
  const q = query.toLowerCase();
  if (item.label.toLowerCase().includes(q)) return true;
  const hex = item.code.toString(16).padStart(4, "0");
  const digits = q.startsWith("0x") ? q.slice(2) : q;
  return digits.length > 0 && /^[0-9a-f]+$/.test(digits) && hex.includes(digits);
}

function renderPicker() {
  const host = $("picker");
  host.innerHTML = "";
  let shown = 0;
  for (const group of state.layout.palette) {
    const items = group.items.filter((item) => pickerMatches(item, pickerQuery));
    if (!items.length) continue;
    shown += items.length;
    const wrap = document.createElement("div");
    wrap.className = "picker-group";
    wrap.innerHTML = `<div class="picker-group-name">${group.group}</div>`;
    const row = document.createElement("div");
    row.className = "picker-keys";
    for (const { code, label } of items) {
      const b = document.createElement("button");
      b.className = "picker-key";
      b.textContent = label;
      b.title = `0x${code.toString(16).padStart(4, "0")}`;
      b.addEventListener("click", () => assign(code));
      row.appendChild(b);
    }
    wrap.appendChild(row);
    host.appendChild(wrap);
  }
  if (!shown) {
    const empty = document.createElement("div");
    empty.className = "picker-empty";
    empty.textContent = `No keys match “${pickerQuery}”. Use the raw keycode field above.`;
    host.appendChild(empty);
  }
}

$("picker-search").addEventListener("input", (e) => {
  pickerQuery = e.target.value.trim();
  renderPicker();
});

async function assign(code) {
  if (!state.selected) return;
  return writeKey(state.selected.row, state.selected.col, code);
}

async function writeKey(row, col, code) {
  if (!state.keycodes) {
    return setStatus($("keymap-status"), "Read the keymap from the keyboard first.", "err");
  }
  setStatus($("keymap-status"), `Writing ${state.labelFor(code)} to ${row},${col}…`);
  const res = await window.zuoya.keymapWriteKey({ layer: state.layer, row, col, code });
  if (!res.ok) return setStatus($("keymap-status"), res.error, "err");
  if (!res.data.ok) {
    return setStatus(
      $("keymap-status"),
      `Wrote ${row},${col} but read back ${res.data.label} — not confirmed.`,
      "err"
    );
  }
  const { rows, cols } = state.layout;
  state.keycodes[state.layer * rows * cols + row * cols + col] = res.data.code;
  paintKeycaps();
  setStatus(
    $("keymap-status"),
    `Set ${row},${col} → ${res.data.label} (confirmed on device).`,
    "ok"
  );
}

// Parse "0x1d", "1d", "001D" (hex) or a plain decimal into a 0..0xffff code.
function parseCode(text) {
  const t = text.trim();
  if (!t) return null;
  const hex = /^0x[0-9a-f]+$/i.test(t) || /^[0-9a-f]*[a-f][0-9a-f]*$/i.test(t);
  const n = hex ? Number.parseInt(t.replace(/^0x/i, ""), 16) : Number.parseInt(t, 10);
  if (!Number.isInteger(n) || n < 0 || n > 0xffff) return null;
  return n;
}

$("raw-assign").addEventListener("click", () => {
  const code = parseCode($("raw-hex").value);
  if (code == null)
    return setStatus(
      $("keymap-status"),
      "Enter a code from 0x0000 to 0xFFFF (e.g. 0x5201).",
      "err"
    );
  assign(code);
});
$("raw-hex").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("raw-assign").click();
});

$("picker-close").addEventListener("click", clearSelection);

$("btn-keymap-baseline").addEventListener("click", () =>
  withBusy($("btn-keymap-baseline"), async () => {
    setStatus($("keymap-status"), "Reading the keymap to save as baseline…");
    const res = await window.zuoya.keymapSaveBaseline();
    if (!res.ok) return setStatus($("keymap-status"), res.error, "err");
    setStatus(
      $("keymap-status"),
      `Saved baseline: ${res.data.keys} keys across all layers. Reset will restore this.`,
      "ok"
    );
  })
);

$("btn-keymap-reset").addEventListener("click", () =>
  withBusy($("btn-keymap-reset"), async () => {
    const info = await window.zuoya.keymapBaselineInfo();
    if (!info.ok) return setStatus($("keymap-status"), info.error, "err");
    if (!info.data.saved) {
      return setStatus(
        $("keymap-status"),
        "No baseline saved yet. Use “Save as baseline” on a known-good keymap first.",
        "err"
      );
    }
    const ok = window.confirm(
      `Overwrite the keymap on the keyboard with the baseline saved ${fmtDate(info.data.created)}? This replaces every layer.`
    );
    if (!ok) return setStatus($("keymap-status"), "Reset cancelled.");
    setStatus($("keymap-status"), "Writing the baseline to the keyboard…");
    const res = await window.zuoya.keymapResetToBaseline();
    if (!res.ok) return setStatus($("keymap-status"), res.error, "err");
    if (!res.data.verified) {
      return setStatus(
        $("keymap-status"),
        "Wrote the baseline but the read-back did not match. Read the keymap to check it.",
        "err"
      );
    }
    setStatus($("keymap-status"), "Keymap reset to baseline and confirmed on the keyboard.", "ok");
    $("btn-keymap-read").click();
  })
);

$("btn-keymap-read").addEventListener("click", () =>
  withBusy($("btn-keymap-read"), async () => {
    if (!(await ensureLayout())) return;
    const res = await window.zuoya.keymapRead();
    if (!res.ok) return setStatus($("keymap-status"), res.error, "err");
    state.keycodes = res.data.keycodes;
    state.layerCount = res.data.layerCount;
    if (state.layer >= state.layerCount) state.layer = 0;
    renderLayerTabs();
    paintKeycaps();
    setStatus(
      $("keymap-status"),
      `Read ${state.layerCount} layers. Click a key to reassign it.`,
      "ok"
    );
  })
);

// ---------- Macros ----------
const MAX_DELAY = 64769; // matches src/macros.js MAX_DELAY_MS
const macroState = {
  loaded: false,
  count: 0,
  size: 0,
  slots: [],
  active: 0,
  keyOptions: "",
  bindings: [],
  ignoredBindings: [],
  keymapError: null,
};

// Build grouped <option>s for the key dropdowns from the keymap palette, keeping
// only basic 8-bit keycodes (macros can't carry 16-bit layer/custom codes).
function buildKeyOptions() {
  if (macroState.keyOptions) return;
  let html = "";
  for (const group of state.layout?.palette ?? []) {
    const items = group.items.filter((it) => it.code <= 0xff && it.code > 0);
    if (!items.length) continue;
    html += `<optgroup label="${group.group}">`;
    for (const it of items) html += `<option value="${it.code}">${it.label}</option>`;
    html += "</optgroup>";
  }
  macroState.keyOptions = html || '<option value="4">A</option>';
}

// Client-side byte cost (mirror of macrosByteLength) so the budget updates live.
function macroBytes(steps) {
  let n = 1; // terminator
  for (const s of steps) {
    if (s.type === "text") n += [...String(s.value)].length;
    else if (s.type === "delay") n += 4;
    else n += 3;
  }
  return n;
}
const macrosBytes = () => macroState.slots.reduce((n, s) => n + macroBytes(s), 0);

async function ensureMacros() {
  if (macroState.loaded) return;
  await ensureLayout(); // palette for the key dropdowns (no device needed)
  buildKeyOptions();
  macroState.loaded = true;
}

function renderSlots() {
  const host = $("macro-slots");
  host.innerHTML = "";
  for (let i = 0; i < macroState.count; i++) {
    const b = document.createElement("button");
    b.className = "layer-tab" + (i === macroState.active ? " active" : "");
    b.textContent = `M${i}`;
    b.addEventListener("click", () => {
      macroState.active = i;
      renderSlots();
      renderSteps();
    });
    host.appendChild(b);
  }
}

function updateBudget() {
  const used = macrosBytes();
  const over = used > macroState.size;
  $("macro-budget").textContent = `${used} / ${macroState.size} bytes`;
  $("macro-budget").classList.toggle("err", over);
  $("btn-macro-write").disabled = over;
  renderMacroOverview();
}

// Mirrors describeMacroStep/describeMacro in src/macros.js for the live editor.
function describeMacroStep(step) {
  if (step.type === "text") return `types ${JSON.stringify(String(step.value))}`;
  if (step.type === "tap") return `tap ${state.labelFor(step.code)}`;
  if (step.type === "down") return `hold ${state.labelFor(step.code)}`;
  if (step.type === "up") return `release ${state.labelFor(step.code)}`;
  if (step.type === "delay") return `wait ${step.ms} ms`;
  return `unknown step (${step.type})`;
}

function describeMacroSteps(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return "";
  return steps.map(describeMacroStep).join(" → ");
}

function bindingLocation(b) {
  return `L${b.layer} · key ${b.row},${b.col}`;
}

function renderMacroOverview() {
  const wrap = $("macro-overview");
  if (!macroState.count) {
    wrap.classList.add("hidden");
    return;
  }
  wrap.classList.remove("hidden");
  const inUse = macroState.slots.filter((s) => s && s.length > 0).length;
  const boundSlots = macroState.bindings.filter((b) => b && b.length > 0).length;
  $("macro-overview-title").textContent =
    `${inUse} of ${macroState.count} macro slot(s) in use · ` +
    `${boundSlots} slot(s) bound to keys`;

  const ul = $("macro-overview-list");
  ul.innerHTML = "";
  for (let i = 0; i < macroState.count; i++) {
    const steps = macroState.slots[i] ?? [];
    const used = steps.length > 0;
    const triggers = macroState.bindings[i] ?? [];
    const li = document.createElement("li");
    li.className =
      "macro-overview-row" +
      (used ? " in-use" : " empty") +
      (i === macroState.active ? " active" : "");

    const slot = document.createElement("span");
    slot.className = "macro-overview-slot";
    slot.textContent = `M${i}`;

    const stateEl = document.createElement("span");
    stateEl.className = "macro-overview-state";
    stateEl.textContent = used ? "in use" : "empty";

    const desc = document.createElement("span");
    desc.className = "macro-overview-desc";
    desc.textContent = used ? describeMacroSteps(steps) : "—";

    const bind = document.createElement("span");
    bind.className =
      "macro-overview-bind" +
      (triggers.length ? (used ? " has-bind" : " has-bind warn") : used ? " no-bind" : "");
    bind.textContent = triggers.length
      ? `Bound: ${triggers.map(bindingLocation).join(", ")}`
      : used
        ? "Not bound to any key"
        : "";

    li.append(slot, stateEl, desc, bind);
    li.addEventListener("click", () => {
      macroState.active = i;
      renderSlots();
      renderSteps();
    });
    ul.appendChild(li);
  }

  const note = $("macro-overview-note");
  const ignored = macroState.ignoredBindings ?? [];
  if (macroState.keymapError) {
    note.className = "muted macro-overview-note warn";
    note.textContent = `Key bindings unavailable: ${macroState.keymapError}`;
  } else if (ignored.length) {
    note.className = "muted macro-overview-note warn";
    note.textContent =
      `Macro keycode bound to a slot this keyboard doesn't expose: ` +
      ignored.map((b) => `M${b.slot} on ${bindingLocation(b)}`).join(", ");
  } else {
    note.className = "muted macro-overview-note";
    note.textContent = "";
  }
}

function stepRow(step, idx) {
  const li = document.createElement("li");
  li.className = "macro-step";
  const steps = macroState.slots[macroState.active];
  const badge = { text: "TEXT", tap: "TAP", down: "HOLD ↓", up: "REL ↑", delay: "DELAY" }[
    step.type
  ];

  let control;
  if (step.type === "text") {
    control = document.createElement("input");
    control.type = "text";
    control.value = step.value;
    control.placeholder = "typed literally";
    control.addEventListener("input", () => {
      step.value = control.value;
      updateBudget();
    });
  } else if (step.type === "delay") {
    control = document.createElement("input");
    control.type = "number";
    control.min = 0;
    control.max = MAX_DELAY;
    control.value = step.ms;
    control.className = "macro-ms";
    control.addEventListener("input", () => {
      step.ms = Math.max(0, Math.min(MAX_DELAY, Number(control.value) || 0));
      updateBudget();
    });
  } else {
    control = document.createElement("select");
    control.innerHTML = macroState.keyOptions;
    control.value = String(step.code);
    control.addEventListener("change", () => {
      step.code = Number(control.value);
      renderMacroOverview();
    });
  }
  control.classList.add("macro-value");

  const mk = (txt, title, fn, disabled) => {
    const b = document.createElement("button");
    b.className = "ghost macro-mini";
    b.textContent = txt;
    b.title = title;
    b.disabled = !!disabled;
    b.addEventListener("click", fn);
    return b;
  };
  const move = (from, to) => {
    if (to < 0 || to >= steps.length) return;
    [steps[from], steps[to]] = [steps[to], steps[from]];
    renderSteps();
  };

  const badgeEl = document.createElement("span");
  badgeEl.className = "macro-badge";
  badgeEl.textContent = badge;
  if (step.type === "delay") {
    const ms = document.createElement("span");
    ms.className = "muted macro-unit";
    ms.textContent = "ms";
    li.append(badgeEl, control, ms);
  } else {
    li.append(badgeEl, control);
  }
  li.append(
    mk("↑", "Move up", () => move(idx, idx - 1), idx === 0),
    mk("↓", "Move down", () => move(idx, idx + 1), idx === steps.length - 1),
    mk("✕", "Remove", () => {
      steps.splice(idx, 1);
      renderSteps();
    })
  );
  return li;
}

function renderSteps() {
  $("macro-editor").classList.remove("hidden");
  $("macro-target").textContent = `Macro ${macroState.active}`;
  const ul = $("macro-steps");
  ul.innerHTML = "";
  const steps = macroState.slots[macroState.active] ?? [];
  if (!steps.length) {
    ul.innerHTML = '<li class="macro-empty muted">Empty — add a step below.</li>';
  } else {
    steps.forEach((s, i) => ul.appendChild(stepRow(s, i)));
  }
  updateBudget();
}

// Add-step buttons.
document.querySelectorAll("#macro-editor .macro-add button").forEach((btn) =>
  btn.addEventListener("click", () => {
    const steps = macroState.slots[macroState.active];
    if (!steps) return;
    const kind = btn.dataset.add;
    if (kind === "text") steps.push({ type: "text", value: "" });
    else if (kind === "delay") steps.push({ type: "delay", ms: 100 });
    else if (kind === "tap") steps.push({ type: "tap", code: 0x04 });
    else if (kind === "down") steps.push({ type: "down", code: 0xe1 });
    else if (kind === "up") steps.push({ type: "up", code: 0xe1 });
    renderSteps();
  })
);

// --- Visual macro recorder: capture real keypresses into down/up/delay steps ---
const macroRec = { on: false, map: null, lastTs: 0 };

function recPush(step) {
  const steps = macroState.slots[macroState.active];
  if (!steps) return;
  const now = performance.now();
  if (macroRec.lastTs) {
    const ms = Math.min(60000, Math.round(now - macroRec.lastTs));
    if (ms >= 15) steps.push({ type: "delay", ms });
  }
  macroRec.lastTs = now;
  steps.push(step);
  renderSteps();
}

function recKeyDown(e) {
  if (e.repeat) return; // ignore auto-repeat; a hold is one down + one up
  const code = macroRec.map?.[e.code];
  if (code == null) return;
  e.preventDefault();
  recPush({ type: "down", code });
}
function recKeyUp(e) {
  const code = macroRec.map?.[e.code];
  if (code == null) return;
  e.preventDefault();
  recPush({ type: "up", code });
}

async function stopRecording() {
  macroRec.on = false;
  window.removeEventListener("keydown", recKeyDown, true);
  window.removeEventListener("keyup", recKeyUp, true);
  const btn = $("btn-macro-record");
  btn.textContent = "● Record keys";
  btn.classList.remove("recording");
  setStatus($("macro-status"), "Recording stopped. Trim or reorder steps as needed.", "ok");
}

$("btn-macro-record").addEventListener("click", async () => {
  if (macroRec.on) return stopRecording();
  if (!macroState.slots[macroState.active]) {
    return setStatus($("macro-status"), "Read the macros first, then record.", "err");
  }
  if (!macroRec.map) {
    const res = await window.zuoya.macrosHidKeymap();
    if (!res.ok) return setStatus($("macro-status"), res.error, "err");
    macroRec.map = res.data;
  }
  macroRec.on = true;
  macroRec.lastTs = 0;
  window.addEventListener("keydown", recKeyDown, true);
  window.addEventListener("keyup", recKeyUp, true);
  const btn = $("btn-macro-record");
  btn.textContent = "■ Stop recording";
  btn.classList.add("recording");
  setStatus(
    $("macro-status"),
    "Recording… press keys to capture them (hold = down+up). Click Stop when done.",
    "ok"
  );
});

// Leaving the Macros tab must not keep capturing global keypresses.
document.querySelectorAll(".tab").forEach((t) =>
  t.addEventListener("click", () => {
    if (macroRec.on && t.dataset.view !== "macros") stopRecording();
  })
);

$("btn-macro-read").addEventListener("click", () =>
  withBusy($("btn-macro-read"), async () => {
    await ensureMacros();
    const res = await window.zuoya.macrosRead();
    if (!res.ok) return setStatus($("macro-status"), res.error, "err");
    if (!res.data.supported) {
      $("macro-editor").classList.add("hidden");
      return setStatus($("macro-status"), `No macro support: ${res.data.reason}`, "err");
    }
    macroState.count = res.data.count;
    macroState.size = res.data.size;
    macroState.slots = res.data.macros;
    macroState.bindings = res.data.bindings ?? [];
    macroState.ignoredBindings = res.data.ignoredBindings ?? [];
    macroState.keymapError = res.data.keymapError ?? null;
    if (macroState.active >= macroState.count) macroState.active = 0;
    renderSlots();
    renderSteps();
    const inUse = res.data.macros.filter((m) => m.length > 0).length;
    setStatus(
      $("macro-status"),
      `Read ${res.data.count} macro slot(s) — ${inUse} in use. ` +
        `${res.data.used}/${res.data.size} bytes used.`,
      "ok"
    );
  })
);

$("btn-macro-write").addEventListener("click", () =>
  withBusy($("btn-macro-write"), async () => {
    const res = await window.zuoya.macrosWrite(macroState.slots);
    if (!res.ok) return setStatus($("macro-status"), res.error, "err");
    setStatus(
      $("macro-status"),
      `Wrote macros to the keyboard — ${res.data.used}/${res.data.size} bytes.`,
      "ok"
    );
  })
);

$("btn-macro-reset").addEventListener("click", () =>
  withBusy($("btn-macro-reset"), async () => {
    const res = await window.zuoya.macrosReset();
    if (!res.ok) return setStatus($("macro-status"), res.error, "err");
    macroState.slots = macroState.slots.map(() => []);
    renderSteps();
    setStatus($("macro-status"), `Cleared all ${res.data.count} macros on the keyboard.`, "ok");
  })
);

// ---------- Kanata ----------
const kanata = { loaded: false, seq: 0, last: null };

async function detectKanata() {
  const res = await window.zuoya.kanataDetect();
  if (!res.ok) return;
  const { installed, version, uinput, help } = res.data;
  const parts = [
    installed ? `✓ kanata ${version ? `(${version})` : "found"}` : "✗ kanata not on PATH",
    uinput ? "✓ /dev/uinput writable" : "✗ /dev/uinput not writable",
  ];
  const el = $("kanata-detect");
  el.textContent = parts.join("   ·   ");
  el.className = "kanata-detect" + (installed && uinput ? " ok" : " warn");
  const helpEl = $("kanata-help");
  const steps = help?.steps ?? [];
  helpEl.hidden = steps.length === 0;
  helpEl.textContent = steps.length
    ? "Setup needed:\n" +
      steps
        .map(
          (st, i) =>
            `${i + 1}. ${st.label}\n` +
            (st.command ? `   $ ${st.command}\n` : "") +
            (st.detail ? `   ${st.detail}\n` : "")
        )
        .join("")
    : "";
}

async function ensureKanata() {
  if (kanata.loaded) return;
  kanata.loaded = true;
  detectKanata();
  pollKanata();
  setInterval(pollKanata, 1000);
}

// Update Start/Stop enablement and the run-state label from the runner status.
function renderKanataRun(st = kanata.last ?? {}) {
  kanata.last = st;
  const running = !!st.running;
  const hasConfig = $("kanata-config").value.trim().length > 0;
  let label = "Not running";
  if (running) label = `Running (pid ${st.pid})`;
  else if (st.exit?.error) label = `Failed to start: ${st.exit.error}`;
  else if (st.exit) label = `Stopped (exit code ${st.exit.code ?? "none"})`;
  $("kanata-run-state").textContent = label;
  $("btn-kanata-start").disabled = running || !hasConfig;
  $("btn-kanata-stop").disabled = !running;
}

async function pollKanata() {
  const res = await window.zuoya.kanataLogs(kanata.seq);
  if (!res.ok) return;
  const d = res.data;
  if (d.lines.length) {
    const log = $("kanata-log");
    const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 4;
    log.textContent += d.lines.map((l) => l.text).join("\n") + "\n";
    if (atBottom) log.scrollTop = log.scrollHeight;
  }
  kanata.seq = d.seq;
  renderKanataRun(d);
}

$("btn-kanata-detect").addEventListener("click", () =>
  withBusy($("btn-kanata-detect"), detectKanata)
);

$("btn-kanata-generate").addEventListener("click", () =>
  withBusy($("btn-kanata-generate"), async () => {
    const res = await window.zuoya.kanataGenerate();
    if (!res.ok) return setStatus($("kanata-status"), res.error, "err");
    $("kanata-config").value = res.data.config;
    $("btn-kanata-save").disabled = false;
    renderKanataRun();
    const skipped = res.data.skipped.length
      ? ` (${res.data.skipped.length} key(s) passed through unmanaged)`
      : "";
    setStatus(
      $("kanata-status"),
      `Generated a config for ${res.data.mapped} keys${skipped}. Edit it, then Save.`,
      "ok"
    );
  })
);

$("kanata-config").addEventListener("input", () => renderKanataRun());

$("btn-kanata-start").addEventListener("click", () =>
  withBusy($("btn-kanata-start"), async () => {
    const res = await window.zuoya.kanataStart($("kanata-config").value);
    if (!res.ok) return setStatus($("kanata-status"), res.error, "err");
    $("kanata-log").textContent = "";
    kanata.seq = res.data.seq;
    renderKanataRun(res.data);
    setStatus($("kanata-status"), "Kanata started. Stop it here or from the terminal.", "ok");
  })
);

$("btn-kanata-stop").addEventListener("click", () =>
  withBusy($("btn-kanata-stop"), async () => {
    const res = await window.zuoya.kanataStop();
    if (!res.ok) return setStatus($("kanata-status"), res.error, "err");
    renderKanataRun(res.data);
  })
);

$("btn-kanata-save").addEventListener("click", () =>
  withBusy($("btn-kanata-save"), async () => {
    const config = $("kanata-config").value;
    if (!config.trim())
      return setStatus($("kanata-status"), "Nothing to save — generate a config first.", "err");
    const res = await window.zuoya.kanataSave(config);
    if (!res.ok) return setStatus($("kanata-status"), res.error, "err");
    if (res.data.canceled) return;
    setStatus(
      $("kanata-status"),
      `Saved to ${res.data.path}. Run: kanata --cfg "${res.data.path}"`,
      "ok"
    );
  })
);

// ---------- Lighting ----------
const LIGHT_FIELDS = ["effect", "brightness", "speed", "hue", "sat"];
const lighting = { loaded: false, debounce: null, effectIndex: 0 };

// --- color math (all hue/sat/val in 0..1) -----------------------------------
function hsvToRgb(h, s, v) {
  h = ((h % 1) + 1) % 1; // wrap
  const H = h * 360,
    c = v * s,
    x = c * (1 - Math.abs(((H / 60) % 2) - 1)),
    m = v - c;
  const [r, g, b] =
    H < 60
      ? [c, x, 0]
      : H < 120
        ? [x, c, 0]
        : H < 180
          ? [0, c, x]
          : H < 240
            ? [0, x, c]
            : H < 300
              ? [x, 0, c]
              : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}
function hsvCss(h, s, v) {
  const [r, g, b] = hsvToRgb(h, s, v);
  return `rgb(${r}, ${g}, ${b})`;
}
function rgbToHsv(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  return [h, max ? d / max : 0, max];
}
// Swatch/preview helper: hue+sat bytes at a given value (0..1). Value pinned full
// by default so the color identity shows even when keyboard brightness is low.
function hsvToCss(h, s, v = 1) {
  return hsvCss(h / 255, s / 255, v);
}

// --- effect catalog ----------------------------------------------------------
// The real GMK104 effect menu (menus → Lighting → Backlight → Effect in the VIA
// JSON) comes from the main process via lighting:effects; these names are the
// fallback used before it loads. IMPORTANT: 1 is Wave and 6 (LIGHT_MODE) is the
// steady/solid-colour mode — NOT conventional QMK's 1 = Solid! Each id also has
// an approximate in-app simulator led(c, k, t) for the preview keyboard.
const FALLBACK_EFFECTS = [
  { id: 0, key: "OFF_MODE", name: "Off" },
  { id: 1, key: "WAVE_MODE", name: "Wave" },
  { id: 2, key: "COLOUR_CLOUD_MODE", name: "Colour cloud" },
  { id: 3, key: "VORTEX_MODE", name: "Vortex" },
  { id: 4, key: "MIX_COLOUR_MODE", name: "Mix colour (uniform, cycles)" },
  { id: 5, key: "BREATHE_MODE", name: "Breathe (gradient)" },
  { id: 6, key: "LIGHT_MODE", name: "Static (Normal)" },
  { id: 7, key: "SLOWLY_OFF_MODE", name: "Slowly off" },
  { id: 8, key: "STONE_MODE", name: "Stone" },
  { id: 9, key: "LASER_MODE", name: "Laser" },
  { id: 10, key: "STARRY_MODE", name: "Starry" },
  { id: 11, key: "FLOWERS_OPEN_MODE", name: "Flowers open" },
  { id: 12, key: "TRAVERSE_MODE", name: "Traverse" },
  { id: 13, key: "WAVE_BAR_MODE", name: "Wave bar" },
  { id: 14, key: "METEOR_MODE", name: "Meteor" },
  { id: 15, key: "RAIN_MODE", name: "Rain" },
  { id: 16, key: "SCAN_MODE", name: "Scan" },
  { id: 17, key: "TRIGGER_COLOUR_MODE", name: "Trigger colour" },
  { id: 18, key: "CENTER_SPREAD_MODE", name: "Centre spread" },
];
const LIGHTING_EFFECTS = [];
let lightingEffectsLoaded = false;
const effectList = () => (LIGHTING_EFFECTS.length ? LIGHTING_EFFECTS : FALLBACK_EFFECTS);
function effectFor(index) {
  const list = effectList();
  return list.find((e) => e.id === Number(index)) ?? list.find((e) => e.id === 6) ?? list[0];
}

// Preview simulators per firmware effect id. `c` = {h,s,v,speed,w,h2,w2};
// `k` = key {cx,cy,rnd}; `t` = seconds. Approximations for the UI only.
const EFFECT_SIMS = {
  0: { animated: false, led: () => "#000000" },
  1: {
    animated: true,
    led: (c, k, t) => hsvCss(k.cx / c.w - t * (0.05 + c.speed * 0.5), c.s, c.v),
  },
  2: {
    animated: true,
    led: (c, k, t) => {
      const n = 0.5 + 0.5 * Math.sin(t * (0.5 + c.speed * 2) + k.rnd * 6.28 + k.cx * 0.2);
      return hsvCss(c.h + 0.08 * n, c.s, c.v * (0.45 + 0.55 * n));
    },
  },
  3: {
    animated: true,
    led: (c, k, t) => {
      const ang = Math.atan2(k.cy - c.h2, k.cx - c.w2) / (2 * Math.PI);
      return hsvCss(ang + t * (0.04 + c.speed * 0.4), c.s, c.v);
    },
  },
  4: {
    animated: true,
    led: (c, k, t) =>
      hsvCss(c.h + (k.cx / c.w) * 0.5 + (k.cy / c.h) * 0.2 + t * (0.03 + c.speed * 0.3), c.s, c.v),
  },
  5: {
    animated: true,
    led: (c, k, t) => {
      const b = 0.12 + 0.88 * (0.5 + 0.5 * Math.sin(t * (0.5 + c.speed * 3)));
      return hsvCss(c.h, c.s, c.v * b);
    },
  },
  6: { animated: false, led: (c) => hsvCss(c.h, c.s, c.v) }, // steady solid colour
  7: {
    animated: true,
    led: (c, k, t) => hsvCss(c.h, c.s, c.v * (1 - ((t * (0.15 + c.speed * 0.6)) % 1))),
  },
  8: {
    animated: false,
    led: (c, k) => hsvCss(c.h, c.s, c.v * (0.35 + 0.65 * k.rnd)),
  },
  9: {
    animated: true,
    led: (c, k, t) => {
      const p = 0.5 + 0.5 * Math.sin(k.cx * 0.5 - t * (2 + c.speed * 8));
      return hsvCss(c.h, c.s, c.v * (p > 0.85 ? 1 : 0.08));
    },
  },
  10: {
    animated: true,
    led: (c, k, t) => {
      const p = 0.5 + 0.5 * Math.sin(t * (1 + c.speed * 5) + k.rnd * 40);
      return hsvCss(c.h, c.s, c.v * Math.max(0, (p - 0.7) / 0.3));
    },
  },
  11: {
    animated: true,
    led: (c, k, t) => {
      const d = Math.hypot(k.cx - c.w2, k.cy - c.h2);
      const p = 0.5 + 0.5 * Math.sin(d * 1.2 - t * (1 + c.speed * 4));
      return hsvCss(c.h + 0.1 * p, Math.max(c.s, 0.5), c.v * (0.15 + 0.85 * p));
    },
  },
  12: {
    animated: true,
    led: (c, k, t) => {
      const p = 0.5 + 0.5 * Math.sin((k.cx + k.cy) * 0.4 - t * (1 + c.speed * 5));
      return hsvCss(c.h, c.s, c.v * (0.15 + 0.85 * p));
    },
  },
  13: {
    animated: true,
    led: (c, k, t) => {
      const p = 0.5 + 0.5 * Math.sin(k.cx * 0.6 - t * (1 + c.speed * 4));
      return hsvCss(c.h, c.s, c.v * p);
    },
  },
  14: {
    animated: true,
    led: (c, k, t) => {
      const head = ((t * (0.2 + c.speed * 0.8) + k.cy / c.h) % 1) * c.w;
      const band = Math.max(0, 1 - Math.abs(k.cx - head) / 6);
      return hsvCss(c.h, c.s, c.v * Math.max(0.06, band));
    },
  },
  15: {
    animated: true,
    led: (c, k, t) => {
      const p = 0.5 + 0.5 * Math.sin(t * (0.6 + c.speed * 3) + k.rnd * Math.PI * 2);
      const lit = Math.max(0, (p - 0.55) / 0.45);
      const hue = c.s < 0.05 ? k.rnd : c.h;
      return hsvCss(hue, Math.max(c.s, 0.6), c.v * lit);
    },
  },
  16: {
    animated: true,
    led: (c, k, t) => {
      const x = ((t * (0.2 + c.speed * 0.8)) % 1) * c.w;
      const lit = Math.max(0, 1 - Math.abs(k.cx - x) / 5);
      return hsvCss(c.h, c.s, c.v * Math.max(0.08, lit));
    },
  },
  17: {
    animated: true,
    led: (c, k, t) => {
      const step = Math.floor(t * (2 + c.speed * 8));
      const hit = Math.sin((step + 1) * 12.9898 + k.rnd * 78.233) > 0.85;
      return hsvCss(c.h, c.s, c.v * (hit ? 1 : 0.15));
    },
  },
  18: {
    animated: true,
    led: (c, k, t) => {
      const d = Math.hypot(k.cx - c.w2, k.cy - c.h2);
      const p = Math.max(0, Math.sin(t * (1 + c.speed * 5) - d * 0.5));
      return hsvCss(c.h, c.s, c.v * (0.1 + 0.9 * p * p));
    },
  },
};

// --- preview keyboard --------------------------------------------------------
const PREVIEW_UNIT = 26; // px per 1u in the preview (smaller than the editor's)
const lightPreview = { built: false, leds: [], raf: null, start: 0, w2: 0, h2: 0 };

function buildLightPreview() {
  if (lightPreview.built || !state.layout) return;
  const host = $("light-keyboard");
  const { width, height, keys } = state.layout;
  host.style.width = `${width * PREVIEW_UNIT + 20}px`;
  host.style.height = `${height * PREVIEW_UNIT + 20}px`;
  host.innerHTML = "";
  lightPreview.leds = [];
  let seed = 1;
  for (const k of keys) {
    const el = document.createElement("div");
    el.className = "led";
    el.style.left = `${k.x * PREVIEW_UNIT}px`;
    el.style.top = `${k.y * PREVIEW_UNIT}px`;
    el.style.width = `${k.w * PREVIEW_UNIT - 3}px`;
    el.style.height = `${k.h * PREVIEW_UNIT - 3}px`;
    host.appendChild(el);
    // Deterministic per-key pseudo-random, stable across frames.
    const rnd = Math.abs(Math.sin(seed++ * 12.9898) * 43758.5453) % 1;
    lightPreview.leds.push({
      el,
      cx: k.x + k.w / 2,
      cy: k.y + k.h / 2,
      rnd,
    });
  }
  lightPreview.w2 = width / 2;
  lightPreview.h2 = height / 2;
  lightPreview.built = true;
}

function renderPreviewFrame() {
  const eff = effectFor(lighting.effectIndex);
  const sim = EFFECT_SIMS[eff.id] ?? EFFECT_SIMS[6];
  const c = {
    h: Number($("hue").value) / 255,
    s: Number($("sat").value) / 255,
    v: Number($("brightness").value) / 4,
    speed: Number($("speed").value) / 255,
    w: state.layout.width,
    h2: lightPreview.h2,
    w2: lightPreview.w2,
  };
  const t = (performance.now() - lightPreview.start) / 1000;
  for (const led of lightPreview.leds) {
    led.el.style.background = sim.led(c, led, t);
  }
  $("light-preview-note").textContent = sim.animated
    ? `${eff.name} — animated`
    : `${eff.name} — static`;
}

function startLightAnim() {
  buildLightPreview();
  if (!lightPreview.built || lightPreview.raf != null) return;
  lightPreview.start = performance.now();
  const tick = () => {
    renderPreviewFrame();
    lightPreview.raf = requestAnimationFrame(tick);
  };
  lightPreview.raf = requestAnimationFrame(tick);
}
function stopLightAnim() {
  if (lightPreview.raf != null) cancelAnimationFrame(lightPreview.raf);
  lightPreview.raf = null;
}

// --- effect dropdown + color picker wiring -----------------------------------
function buildEffectMenu() {
  const sel = $("effect-mode");
  sel.innerHTML = effectList()
    .map((e) => `<option value="${e.id}">${e.name}</option>`)
    .join("");
}
function setEffectIndex(index, { pushLive } = {}) {
  lighting.effectIndex = index;
  $("effect").value = index;
  $("effect-val").textContent = index;
  const eff = effectFor(index);
  $("effect-mode").value = String(index);
  $("effect-mode-name").textContent = eff.name;
  if (pushLive) pushLight("effect", index);
}
// Reflect current hue/sat into the swatch, the color picker and its hex label.
function syncColorInputs() {
  const h = Number($("hue").value),
    s = Number($("sat").value);
  const css = hsvToCss(h, s);
  $("light-swatch").style.background = css;
  const [r, g, b] = hsvToRgb(h / 255, s / 255, 1);
  const hex = "#" + [r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("");
  $("light-color").value = hex;
  $("light-hex").textContent = hex.toUpperCase();
}

function reflectLight(values) {
  for (const f of LIGHT_FIELDS) {
    if (values[f] == null) continue;
    $(f).value = values[f];
    $(`${f}-val`).textContent = values[f];
  }
  if (values.effect != null) setEffectIndex(Number(values.effect));
  syncColorInputs();
}

async function ensureLighting() {
  if (!lightingEffectsLoaded) {
    lightingEffectsLoaded = true;
    const fx = await window.zuoya.lightingEffects();
    if (fx.ok && Array.isArray(fx.data)) {
      LIGHTING_EFFECTS.splice(0, LIGHTING_EFFECTS.length, ...fx.data);
    }
  }
  buildEffectMenu();
  if (await ensureLayout()) buildLightPreview();
  startLightAnim();
  if (lighting.loaded) return;
  lighting.loaded = true;
  // Try to load current values, but a disconnected board shouldn't block the UI.
  const res = await window.zuoya.lightingRead();
  if (res.ok) {
    reflectLight(res.data);
    setStatus($("light-status"), "Loaded current lighting from the keyboard.", "ok");
  } else {
    setStatus($("light-status"), `Couldn’t read lighting: ${res.error}`, "err");
  }
}

// Push a field to hardware, debounced so we don't flood HID.
function pushLight(field, value, label) {
  clearTimeout(lighting.debounce);
  lighting.debounce = setTimeout(async () => {
    const res = await window.zuoya.lightingSet({ [field]: value });
    if (!res.ok) setStatus($("light-status"), res.error, "err");
    else setStatus($("light-status"), label ?? `Set ${field} → ${value} (live).`, "ok");
  }, 60);
}

// Push one field live as the slider moves.
function wireLightSlider(field) {
  const input = $(field);
  input.addEventListener("input", () => {
    $(`${field}-val`).textContent = input.value;
    if (field === "effect") setEffectIndex(Number(input.value));
    if (field === "hue" || field === "sat") syncColorInputs();
    pushLight(field, Number(input.value));
  });
}
LIGHT_FIELDS.forEach(wireLightSlider);

// Named-effect dropdown.
$("effect-mode").addEventListener("change", (e) => {
  setEffectIndex(Number(e.target.value), { pushLive: true });
});

// Color picker -> hue & saturation (brightness stays its own control).
$("light-color").addEventListener("input", (e) => {
  const hex = e.target.value;
  const r = parseInt(hex.slice(1, 3), 16),
    g = parseInt(hex.slice(3, 5), 16),
    b = parseInt(hex.slice(5, 7), 16);
  const [h, s] = rgbToHsv(r, g, b);
  const hue = Math.round(h * 255),
    sat = Math.round(s * 255);
  $("hue").value = hue;
  $("hue-val").textContent = hue;
  $("sat").value = sat;
  $("sat-val").textContent = sat;
  syncColorInputs();
  pushLight("hue", hue);
  // Coalesced with the hue push above; send sat right after.
  setTimeout(() => window.zuoya.lightingSet({ sat }), 80);
});

$("btn-light-read").addEventListener("click", () =>
  withBusy($("btn-light-read"), async () => {
    const res = await window.zuoya.lightingRead();
    if (!res.ok) return setStatus($("light-status"), res.error, "err");
    reflectLight(res.data);
    setStatus($("light-status"), "Loaded current lighting from the keyboard.", "ok");
  })
);

$("btn-light-save").addEventListener("click", () =>
  withBusy($("btn-light-save"), async () => {
    const res = await window.zuoya.lightingSave();
    if (!res.ok) return setStatus($("light-status"), res.error, "err");
    setStatus($("light-status"), "Saved to keyboard flash — survives a replug.", "ok");
  })
);

// ---------- Game lighting ----------
const gameLight = { loaded: false, games: [], poll: null, seq: 0 };

async function ensureGameLight() {
  if (!gameLight.loaded) {
    const res = await window.zuoya.gameLightInfo();
    if (!res.ok) return setStatus($("gl-status"), res.error, "err");
    gameLight.loaded = true;
    gameLight.games = res.data.games;

    $("gl-game").innerHTML = gameLight.games
      .map((g) => `<option value="${g.id}">${g.title}</option>`)
      .join("");
    $("gl-rule-list").innerHTML = res.data.rules
      .map(
        (r) =>
          `<label class="gl-rule"><input type="checkbox" class="gl-rule-cb" value="${r.id}" checked /> ${r.label}</label>`
      )
      .join("");
    reflectGameSetup();
  }
  // Re-sync running state every time the tab is opened (it may have been started
  // earlier and kept running while another tab was shown).
  const st = await window.zuoya.gameLightStatus(0);
  if (st.ok) {
    glRunningUI(st.data.running);
    $("gl-rule").textContent = st.data.rule ?? "—";
    gameLight.seq = st.data.seq;
    if (st.data.running) startGamePoll();
  }
}

function reflectGameSetup() {
  const g = gameLight.games.find((x) => x.id === $("gl-game").value) ?? gameLight.games[0];
  if (!g) return;
  $("gl-setup-note").textContent = g.launchNote;
  $("gl-setup-path").textContent = g.configPath;
  $("gl-setup-cfg").textContent = g.configText;
}
$("gl-game").addEventListener("change", reflectGameSetup);
$("gl-lowhp").addEventListener("input", (e) => {
  $("gl-lowhp-val").textContent = e.target.value;
});

function glEnabledRules() {
  return [...document.querySelectorAll(".gl-rule-cb")].filter((c) => c.checked).map((c) => c.value);
}

function glRunningUI(running) {
  $("btn-gl-start").disabled = running;
  $("btn-gl-stop").disabled = !running;
  $("gl-game").disabled = running;
}

function startGamePoll() {
  stopGamePoll();
  gameLight.poll = setInterval(async () => {
    const res = await window.zuoya.gameLightStatus(gameLight.seq);
    if (!res.ok) return;
    const st = res.data;
    gameLight.seq = st.seq;
    $("gl-rule").textContent = st.rule ?? "—";
    if (!st.running) {
      glRunningUI(false);
      stopGamePoll();
    }
    if (st.lastError) setStatus($("gl-status"), st.lastError, "err");
  }, 1000);
}
function stopGamePoll() {
  if (gameLight.poll) clearInterval(gameLight.poll);
  gameLight.poll = null;
}

$("btn-gl-start").addEventListener("click", () =>
  withBusy($("btn-gl-start"), async () => {
    const res = await window.zuoya.gameLightStart({
      game: $("gl-game").value,
      lowHealthAt: Number($("gl-lowhp").value),
      enabled: glEnabledRules(),
    });
    if (!res.ok) return setStatus($("gl-status"), res.error, "err");
    gameLight.seq = 0;
    glRunningUI(true);
    setStatus(
      $("gl-status"),
      `Listening for ${$("gl-game").value.toUpperCase()} on port ${res.data.port}. Start a match.`,
      "ok"
    );
    startGamePoll();
  })
);

$("btn-gl-stop").addEventListener("click", () =>
  withBusy($("btn-gl-stop"), async () => {
    const res = await window.zuoya.gameLightStop();
    stopGamePoll();
    glRunningUI(false);
    $("gl-rule").textContent = "—";
    if (!res.ok) return setStatus($("gl-status"), res.error, "err");
    setStatus($("gl-status"), "Stopped. Your own lighting is unchanged.", "ok");
  })
);

// ---------- Lighting schedule ----------
const sched = { loaded: false, slots: [], poll: null, seq: 0 };

// The current RGB controls as a lighting patch (what a new slot captures).
function currentLightPatch() {
  return {
    effect: Number($("effect").value),
    brightness: Number($("brightness").value),
    speed: Number($("speed").value),
    hue: Number($("hue").value),
    sat: Number($("sat").value),
  };
}
function describePatch(p) {
  const name = effectFor(Number(p.effect)).name;
  const pct = Math.round((Number(p.brightness) / 4) * 100);
  return `${name} · hue ${p.hue} · ${pct}%`;
}

function schedRenderRows() {
  $("sched-rows").innerHTML = sched.slots
    .map(
      (s, i) =>
        `<tr data-i="${i}"><td><input class="sched-time-in" type="time" value="${s.time}" /></td>` +
        `<td><span class="sched-swatch" style="background:${hsvToCss(Number(s.patch.hue), Number(s.patch.sat))}"></span>${describePatch(s.patch)}</td>` +
        `<td><button class="sched-del ghost" data-i="${i}" title="Remove">✕</button></td></tr>`
    )
    .join("");
  $("sched-rows")
    .querySelectorAll(".sched-time-in")
    .forEach((inp) =>
      inp.addEventListener("change", (e) => {
        const i = Number(e.target.closest("tr").dataset.i);
        sched.slots[i].time = e.target.value;
        schedSave();
      })
    );
  $("sched-rows")
    .querySelectorAll(".sched-del")
    .forEach((b) =>
      b.addEventListener("click", () => {
        sched.slots.splice(Number(b.dataset.i), 1);
        schedRenderRows();
        schedSave();
      })
    );
}

async function schedSave() {
  const res = await window.zuoya.lightScheduleSet(sched.slots);
  if (!res.ok) setStatus($("sched-status"), res.error, "err");
}

function schedRunningUI(running) {
  $("btn-sched-start").disabled = running;
  $("btn-sched-stop").disabled = !running;
}

async function ensureSchedule() {
  if (sched.loaded) {
    return;
  }
  const res = await window.zuoya.lightScheduleGet();
  if (!res.ok) return setStatus($("sched-status"), res.error, "err");
  sched.loaded = true;
  sched.slots = res.data.slots ?? [];
  schedRenderRows();
  schedRunningUI(res.data.running);
  if (res.data.running) startSchedPoll();
}

$("btn-sched-add").addEventListener("click", () => {
  const time = $("sched-time").value || "20:00";
  sched.slots.push({ time, patch: currentLightPatch() });
  sched.slots.sort((a, b) => a.time.localeCompare(b.time));
  schedRenderRows();
  schedSave();
  setStatus($("sched-status"), `Added a slot at ${time} with the current colors.`, "ok");
});

function startSchedPoll() {
  stopSchedPoll();
  sched.poll = setInterval(async () => {
    const res = await window.zuoya.lightScheduleStatus(sched.seq);
    if (!res.ok) return;
    sched.seq = res.data.seq;
    const idx = res.data.activeIndex;
    if (idx != null && sched.slots[idx]) {
      setStatus($("sched-status"), `Active slot: ${sched.slots[idx].time}`, "ok");
    }
    if (!res.data.running) {
      schedRunningUI(false);
      stopSchedPoll();
    }
  }, 5000);
}
function stopSchedPoll() {
  if (sched.poll) clearInterval(sched.poll);
  sched.poll = null;
}

$("btn-sched-start").addEventListener("click", () =>
  withBusy($("btn-sched-start"), async () => {
    if (!sched.slots.length)
      return setStatus($("sched-status"), "Add at least one slot first.", "err");
    await schedSave();
    const res = await window.zuoya.lightScheduleStart();
    if (!res.ok) return setStatus($("sched-status"), res.error, "err");
    sched.seq = 0;
    schedRunningUI(true);
    startSchedPoll();
    setStatus($("sched-status"), "Schedule running. Lighting will change at each slot.", "ok");
  })
);

$("btn-sched-stop").addEventListener("click", () =>
  withBusy($("btn-sched-stop"), async () => {
    const res = await window.zuoya.lightScheduleStop();
    stopSchedPoll();
    schedRunningUI(false);
    if (!res.ok) return setStatus($("sched-status"), res.error, "err");
    setStatus($("sched-status"), "Schedule stopped.", "ok");
  })
);

// ---------- Profiles ----------
const profiles = { loaded: false };

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString();
}

function renderProfiles(list) {
  const host = $("profile-list");
  host.innerHTML = "";
  if (!list.length) {
    host.innerHTML =
      '<li class="profile-empty muted">No profiles yet. Set up your keymap and lighting, then “Save current”.</li>';
    return;
  }
  for (const p of list) {
    const li = document.createElement("li");
    li.className = "profile-row";
    const meta = p.broken
      ? '<span class="err">unreadable file</span>'
      : `${p.layerCount ?? "?"} layers · ${p.hasLighting ? "with RGB" : "keymap only"}${p.created ? " · " + fmtDate(p.created) : ""}`;
    li.innerHTML =
      `<div class="profile-info"><span class="profile-name">${p.name}</span>` +
      `<span class="muted profile-meta">${meta}</span></div>` +
      `<div class="profile-actions">` +
      `<button class="apply" ${p.broken ? "disabled" : ""}>Apply</button>` +
      `<button class="ghost export" ${p.broken ? "disabled" : ""}>Export</button>` +
      `<button class="ghost danger del">Delete</button></div>`;
    li.querySelector(".apply")?.addEventListener("click", (e) => applyProfile(e.target, p));
    li.querySelector(".export")?.addEventListener("click", () => exportProfile(p));
    li.querySelector(".del").addEventListener("click", () => deleteProfile(p));
    host.appendChild(li);
  }
}

async function refreshProfiles(list) {
  if (!list) {
    const res = await window.zuoya.profilesList();
    if (!res.ok) return setStatus($("profile-status"), res.error, "err");
    list = res.data;
  }
  renderProfiles(list);
}

async function ensureProfiles() {
  if (profiles.loaded) return;
  profiles.loaded = true;
  await refreshProfiles();
}

$("btn-profile-save").addEventListener("click", () => {
  if (wiredLockedNotice("profile-status")) return;
  withBusy($("btn-profile-save"), async () => {
    const name = $("profile-name").value.trim();
    if (!name) return setStatus($("profile-status"), "Give the profile a name first.", "err");
    setStatus($("profile-status"), `Reading the keyboard to save “${name}”…`);
    const res = await window.zuoya.profilesSave(name);
    if (!res.ok) return setStatus($("profile-status"), res.error, "err");
    $("profile-name").value = "";
    renderProfiles(res.data.profiles);
    setStatus($("profile-status"), `Saved “${name}”.`, "ok");
  });
});

$("btn-backup-export").addEventListener("click", () =>
  withBusy($("btn-backup-export"), async () => {
    setStatus($("profile-status"), "Building backup…");
    const res = await window.zuoya.backupExport();
    if (!res.ok) return setStatus($("profile-status"), res.error, "err");
    if (res.data.canceled) return setStatus($("profile-status"), "Backup cancelled.");
    const live = res.data.liveIncluded
      ? "including a snapshot of the keyboard"
      : "library only (keyboard not connected)";
    setStatus(
      $("profile-status"),
      `Backed up ${res.data.count} profiles, ${live}, to ${res.data.path}.`,
      "ok"
    );
  })
);

$("btn-backup-restore").addEventListener("click", () =>
  withBusy($("btn-backup-restore"), async () => {
    const res = await window.zuoya.backupImport();
    if (!res.ok) return setStatus($("profile-status"), res.error, "err");
    if (res.data.canceled) return setStatus($("profile-status"), "Restore cancelled.");
    renderProfiles(res.data.profiles);
    setStatus(
      $("profile-status"),
      `Restored ${res.data.restored} profiles into the library. Nothing was written to the keyboard.`,
      "ok"
    );
  })
);

async function applyProfile(btn, p) {
  if (wiredLockedNotice("profile-status")) return;
  await withBusy(btn, async () => {
    setStatus($("profile-status"), `Writing “${p.name}” to the keyboard…`);
    const res = await window.zuoya.profilesApply(p.file);
    if (!res.ok) return setStatus($("profile-status"), res.error, "err");
    const light = res.data.lightingApplied ? " + RGB" : "";
    setStatus(
      $("profile-status"),
      `Applied “${res.data.name}” — ${res.data.keymap} keys${light} written to the keyboard.`,
      "ok"
    );
  });
}

async function exportProfile(p) {
  const res = await window.zuoya.profilesExport(p.file);
  if (!res.ok) return setStatus($("profile-status"), res.error, "err");
  if (res.data.canceled) return;
  setStatus($("profile-status"), `Exported “${p.name}” → ${res.data.path}`, "ok");
}

async function deleteProfile(p) {
  const res = await window.zuoya.profilesDelete(p.file);
  if (!res.ok) return setStatus($("profile-status"), res.error, "err");
  renderProfiles(res.data.profiles);
  setStatus($("profile-status"), `Deleted “${p.name}”.`, "ok");
}

$("btn-profile-import").addEventListener("click", () =>
  withBusy($("btn-profile-import"), async () => {
    const res = await window.zuoya.profilesImport();
    if (!res.ok) return setStatus($("profile-status"), res.error, "err");
    if (res.data.canceled) return;
    renderProfiles(res.data.profiles);
    setStatus(
      $("profile-status"),
      "Imported a profile. Click Apply to write it to the keyboard.",
      "ok"
    );
  })
);

// ---------- Auto-profile switching ----------
// Mapping persisted as { "<appid>": "<file>", "default": "<file>",
// "__names__": { "<appid>": "<display name>" } }. The __names__ key is ignored
// by the pure picker (it only ever reads numeric ids or "default").
const AP_NAMES = "__names__";
const autoProfile = { loaded: false, poll: null, seq: 0, names: {}, profiles: [], detected: null };

function apProfileOptions(selected) {
  const opts = ['<option value="">— none —</option>'];
  for (const p of autoProfile.profiles) {
    if (p.broken) continue;
    const sel = p.file === selected ? " selected" : "";
    opts.push(`<option value="${p.file}"${sel}>${p.name ?? p.file}</option>`);
  }
  return opts.join("");
}

function apRenderTable(mapping) {
  const rows = [];
  // Default row first.
  rows.push(
    `<tr data-key="default"><td>Default <span class="muted">(no game)</span></td>` +
      `<td><select class="ap-select">${apProfileOptions(mapping.default)}</select></td><td></td></tr>`
  );
  for (const key of Object.keys(mapping)) {
    if (key === "default" || key === AP_NAMES) continue;
    const name = autoProfile.names[key] ?? `App ${key}`;
    rows.push(
      `<tr data-key="${key}"><td>${name} <span class="muted">#${key}</span></td>` +
        `<td><select class="ap-select">${apProfileOptions(mapping[key])}</select></td>` +
        `<td><button class="ap-del ghost" data-key="${key}" title="Remove">✕</button></td></tr>`
    );
  }
  $("ap-rows").innerHTML = rows.join("");
  $("ap-rows")
    .querySelectorAll(".ap-select")
    .forEach((s) => s.addEventListener("change", saveApMapping));
  $("ap-rows")
    .querySelectorAll(".ap-del")
    .forEach((b) =>
      b.addEventListener("click", () => {
        delete autoProfile.names[b.dataset.key];
        b.closest("tr").remove();
        saveApMapping();
      })
    );
}

function collectApMapping() {
  const mapping = { [AP_NAMES]: autoProfile.names };
  $("ap-rows")
    .querySelectorAll("tr")
    .forEach((tr) => {
      const key = tr.dataset.key;
      const file = tr.querySelector(".ap-select")?.value;
      if (file) mapping[key] = file;
    });
  return mapping;
}

async function saveApMapping() {
  const res = await window.zuoya.autoProfileSetMapping(collectApMapping());
  if (!res.ok) setStatus($("ap-status"), res.error, "err");
}

function apRunningUI(running) {
  $("btn-ap-start").disabled = running;
  $("btn-ap-stop").disabled = !running;
}

async function ensureAutoProfile() {
  // Always refresh: the saved-profile list may have changed on the Profiles
  // list above, and the mapping is persisted so rebuilding is lossless.
  const res = await window.zuoya.autoProfileInfo();
  if (!res.ok) return setStatus($("ap-status"), res.error, "err");
  autoProfile.loaded = true;
  autoProfile.profiles = res.data.profiles;
  autoProfile.names = res.data.mapping[AP_NAMES] ?? {};
  apRenderTable(res.data.mapping);
  apRunningUI(res.data.running);
  if (res.data.running && !autoProfile.poll) startApPoll();
  // Refresh what's running so "Map this game" is actionable.
  const d = await window.zuoya.autoProfileDetect();
  autoProfile.detected = d.ok ? d.data : null;
  $("ap-now").textContent = autoProfile.detected?.name ?? "nothing detected";
  $("btn-ap-map").disabled = !autoProfile.detected;
}

$("btn-ap-map").addEventListener("click", () => {
  const d = autoProfile.detected;
  if (!d) return;
  const key = String(d.id);
  autoProfile.names[key] = d.name;
  const mapping = collectApMapping();
  if (!(key in mapping)) mapping[key] = ""; // add an empty row to assign
  apRenderTable(mapping);
  setStatus($("ap-status"), `Added ${d.name}. Pick a profile for it.`, "ok");
});

function startApPoll() {
  stopApPoll();
  autoProfile.poll = setInterval(async () => {
    const res = await window.zuoya.autoProfileStatus(autoProfile.seq);
    if (!res.ok) return;
    autoProfile.seq = res.data.seq;
    if (res.data.detected?.name) $("ap-now").textContent = res.data.detected.name;
    if (res.data.current?.file) {
      setStatus($("ap-status"), `Active profile: ${res.data.current.file}`, "ok");
    }
    if (!res.data.running) {
      apRunningUI(false);
      stopApPoll();
    }
  }, 2000);
}
function stopApPoll() {
  if (autoProfile.poll) clearInterval(autoProfile.poll);
  autoProfile.poll = null;
}

$("btn-ap-start").addEventListener("click", () => {
  if (wiredLockedNotice("ap-status")) return;
  withBusy($("btn-ap-start"), async () => {
    await saveApMapping();
    const res = await window.zuoya.autoProfileStart(5000);
    if (!res.ok) return setStatus($("ap-status"), res.error, "err");
    autoProfile.seq = 0;
    apRunningUI(true);
    startApPoll();
    setStatus($("ap-status"), "Watching for games. Switching profiles automatically.", "ok");
  });
});

$("btn-ap-stop").addEventListener("click", () =>
  withBusy($("btn-ap-stop"), async () => {
    const res = await window.zuoya.autoProfileStop();
    stopApPoll();
    apRunningUI(false);
    if (!res.ok) return setStatus($("ap-status"), res.error, "err");
    setStatus($("ap-status"), "Stopped. Profiles no longer switch on their own.", "ok");
  })
);

// ---------- Screen widgets ----------
const widgets = { loaded: false, active: null };

async function ensureWidgets() {
  if (widgets.loaded) return reflectWidgetStatus();
  const res = await window.zuoya.widgetsList();
  if (!res.ok) return setStatus($("widget-status"), res.error, "err");
  const settings = await window.zuoya.settingsGet();
  if (settings.ok) $("opt-status-bar").checked = !!settings.data.keyboardStatusBar;
  const grid = $("widget-grid");
  grid.innerHTML = "";
  // The built-in widgets, plus a "rotate" tile.
  const tiles = [...res.data, { id: "rotate", name: "Rotate all" }];
  for (const w of tiles) {
    const card = document.createElement("div");
    card.className = "widget-tile";
    card.dataset.id = w.id;
    card.innerHTML =
      `<div class="widget-preview"><img alt="" hidden /><span class="muted">${w.id === "rotate" ? "↻" : "…"}</span></div>` +
      `<div class="widget-meta"><span class="widget-name">${w.name}</span>` +
      `<button class="widget-start" data-id="${w.id}">Start</button></div>`;
    card.querySelector(".widget-start").addEventListener("click", () => startWidget(w.id));
    grid.appendChild(card);
    if (w.id !== "rotate")
      loadWidgetThumb(w.id, card.querySelector("img"), card.querySelector(".widget-preview span"));
  }
  widgets.loaded = true;
  reflectWidgetStatus();
}

async function loadWidgetThumb(id, img, placeholder) {
  const res = await window.zuoya.widgetsPreview(id);
  if (!res.ok) return;
  img.src = res.data;
  img.hidden = false;
  if (placeholder) placeholder.hidden = true;
}

async function startWidget(id) {
  const res = await window.zuoya.widgetsStart(id);
  if (!res.ok) return setStatus($("widget-status"), res.error, "err");
  widgets.active = res.data.active;
  reflectWidgetStatus(res.data);
}

$("btn-widget-stop").addEventListener("click", async () => {
  const res = await window.zuoya.widgetsStop();
  if (!res.ok) return setStatus($("widget-status"), res.error, "err");
  widgets.active = null;
  reflectWidgetStatus(res.data);
});

// Re-render every card thumbnail (e.g. after toggling the status bar on/off).
function refreshWidgetThumbs() {
  for (const card of document.querySelectorAll("#widget-grid .widget-tile")) {
    if (card.dataset.id === "rotate") continue;
    loadWidgetThumb(
      card.dataset.id,
      card.querySelector("img"),
      card.querySelector(".widget-preview span")
    );
  }
}

$("opt-status-bar").addEventListener("change", async (e) => {
  await window.zuoya.settingsSet({ keyboardStatusBar: e.target.checked });
  refreshWidgetThumbs(); // live widget (if running) picks it up on its next tick
});

async function reflectWidgetStatus(status) {
  if (!status) {
    const res = await window.zuoya.widgetsStatus();
    if (!res.ok) return;
    status = res.data;
  }
  widgets.active = status.active;
  $("btn-widget-stop").disabled = !status.running;
  document.querySelectorAll(".widget-tile").forEach((t) => {
    const isActive =
      status.running &&
      (status.rotate ? t.dataset.id === "rotate" : t.dataset.id === status.active);
    t.classList.toggle("active", isActive);
    const btn = t.querySelector(".widget-start");
    btn.textContent = isActive ? "Running" : "Start";
    btn.disabled = isActive;
  });
  if (status.running) {
    setStatus(
      $("widget-status"),
      status.rotate
        ? `Rotating widgets (now: ${status.active}).`
        : `Streaming “${status.active}” to the screen.`,
      "ok"
    );
  } else {
    setStatus(
      $("widget-status"),
      "Live content streamed to the 240×135 panel. Start one and leave it running."
    );
  }
}

// ---------- Custom screen layout editor ----------
const layoutEd = {
  loaded: false,
  schema: { background: "#0b0f17", elements: [] },
  bindings: [],
  poll: null,
  debounce: null,
};

const LAYOUT_FIELDS = {
  text: [
    ["x", "X", "num"],
    ["y", "Y", "num"],
    ["text", "Text", "text"],
    ["size", "Size", "num"],
    ["color", "Color", "color"],
  ],
  time: [
    ["x", "X", "num"],
    ["y", "Y", "num"],
    ["size", "Size", "num"],
    ["color", "Color", "color"],
  ],
  date: [
    ["x", "X", "num"],
    ["y", "Y", "num"],
    ["size", "Size", "num"],
    ["color", "Color", "color"],
  ],
  field: [
    ["x", "X", "num"],
    ["y", "Y", "num"],
    ["binding", "Value", "binding"],
    ["prefix", "Prefix", "text"],
    ["suffix", "Suffix", "text"],
    ["size", "Size", "num"],
    ["color", "Color", "color"],
  ],
  meter: [
    ["x", "X", "num"],
    ["y", "Y", "num"],
    ["w", "W", "num"],
    ["h", "H", "num"],
    ["binding", "Value", "binding"],
    ["label", "Label", "text"],
    ["color", "Color", "color"],
  ],
};
const LAYOUT_DEFAULTS = {
  text: { type: "text", x: 120, y: 100, text: "Text", size: 16, color: "#e6ecf5" },
  time: { type: "time", x: 120, y: 46, size: 24, color: "#e6ecf5" },
  date: { type: "date", x: 120, y: 68, size: 12, color: "#8aa0bd" },
  field: {
    type: "field",
    x: 120,
    y: 100,
    binding: "cpu",
    prefix: "",
    suffix: "",
    size: 16,
    color: "#e6ecf5",
  },
  meter: {
    type: "meter",
    x: 20,
    y: 108,
    w: 120,
    h: 12,
    binding: "cpu",
    label: "CPU",
    color: "#5b9dff",
  },
};

function layoutInput([key, label, kind], el, i) {
  const id = `le-${i}-${key}`;
  if (kind === "binding") {
    const opts = layoutEd.bindings
      .map((b) => `<option value="${b}"${el[key] === b ? " selected" : ""}>${b}</option>`)
      .join("");
    return `<label class="le-field"><span>${label}</span><select data-i="${i}" data-key="${key}">${opts}</select></label>`;
  }
  const type = kind === "num" ? "number" : kind === "color" ? "color" : "text";
  const val = el[key] ?? (kind === "num" ? 0 : "");
  return `<label class="le-field"><span>${label}</span><input id="${id}" type="${type}" data-i="${i}" data-key="${key}" data-kind="${kind}" value="${String(val).replace(/"/g, "&quot;")}" /></label>`;
}

function renderLayoutElements() {
  const host = $("layout-elements");
  if (!layoutEd.schema.elements.length) {
    host.innerHTML = '<div class="muted le-empty">No elements yet — add one above.</div>';
    return;
  }
  host.innerHTML = layoutEd.schema.elements
    .map((el, i) => {
      const fields = (LAYOUT_FIELDS[el.type] ?? []).map((f) => layoutInput(f, el, i)).join("");
      return `<div class="le-row"><span class="le-type">${el.type}</span>${fields}<button class="le-del ghost" data-i="${i}" title="Remove">✕</button></div>`;
    })
    .join("");
  host.querySelectorAll("input, select").forEach((inp) =>
    inp.addEventListener("input", () => {
      const el = layoutEd.schema.elements[Number(inp.dataset.i)];
      if (!el) return;
      el[inp.dataset.key] = inp.dataset.kind === "num" ? Number(inp.value) : inp.value;
      scheduleLayoutPreview();
    })
  );
  host.querySelectorAll(".le-del").forEach((b) =>
    b.addEventListener("click", () => {
      layoutEd.schema.elements.splice(Number(b.dataset.i), 1);
      renderLayoutElements();
      scheduleLayoutPreview();
    })
  );
}

function scheduleLayoutPreview() {
  clearTimeout(layoutEd.debounce);
  layoutEd.debounce = setTimeout(async () => {
    const res = await window.zuoya.layoutPreview(layoutEd.schema);
    if (res.ok) $("layout-preview").src = res.data.dataUrl;
  }, 150);
}

function layoutRunningUI(running) {
  $("btn-layout-start").disabled = running;
  $("btn-layout-stop").disabled = !running;
}

async function ensureLayoutEditor() {
  if (!layoutEd.loaded) {
    const info = await window.zuoya.layoutInfo();
    if (info.ok) layoutEd.bindings = info.data.bindings;
    const res = await window.zuoya.layoutGet();
    if (!res.ok) return setStatus($("layout-status"), res.error, "err");
    layoutEd.loaded = true;
    layoutEd.schema = res.data.schema;
    renderLayoutElements();
    layoutRunningUI(res.data.running);
    if (res.data.running) startLayoutPoll();
  }
  scheduleLayoutPreview();
}

// Panel is 135px tall; keep newly added meters from landing on top of each other.
// Mirror of placeMeter() in src/layout-canvas.js — renderer can't import ESM over
// file://, so keep the two in sync (tests live in test-layout-canvas.js).
const LAYOUT_PANEL_H = 135;
const METER_GAP = 4;
function meterRowsOverlap(ay, ah, by, bh) {
  return ay < by + bh && by < ay + ah;
}
function placeNewElement(type) {
  const el = { ...LAYOUT_DEFAULTS[type] };
  if (type !== "meter") return el;
  const h = el.h ?? 12;
  const step = h + METER_GAP;
  const meters = layoutEd.schema.elements.filter((e) => e.type === "meter");
  const collides = (y) => meters.some((m) => meterRowsOverlap(y, h, m.y ?? 0, m.h ?? h));
  // 1) Scan downward from the default slot for the first gap that fits on-panel
  //    (this also reuses space freed by deleting a meter in the middle).
  for (let y = el.y; y + h <= LAYOUT_PANEL_H; y += step) {
    if (!collides(y)) {
      el.y = y;
      return el;
    }
  }
  // 2) Scan upward from the default slot toward the top.
  for (let y = el.y - step; y >= 0; y -= step) {
    if (!collides(y)) {
      el.y = y;
      return el;
    }
  }
  // 3) Panel is full: keep stacking just below the lowest meter (may sit past the
  //    panel edge) rather than snapping back onto an existing one.
  if (meters.length) {
    el.y = Math.max(...meters.map((m) => (m.y ?? 0) + (m.h ?? h))) + METER_GAP;
  }
  return el;
}

document.querySelectorAll("[data-add-el]").forEach((btn) =>
  btn.addEventListener("click", () => {
    const type = btn.dataset.addEl;
    layoutEd.schema.elements.push(placeNewElement(type));
    renderLayoutElements();
    scheduleLayoutPreview();
  })
);

function startLayoutPoll() {
  stopLayoutPoll();
  layoutEd.poll = setInterval(async () => {
    const res = await window.zuoya.layoutStatus();
    if (!res.ok) return;
    if (res.data.lastError) setStatus($("layout-status"), res.data.lastError, "err");
    if (!res.data.running) {
      layoutRunningUI(false);
      stopLayoutPoll();
    }
  }, 3000);
}
function stopLayoutPoll() {
  if (layoutEd.poll) clearInterval(layoutEd.poll);
  layoutEd.poll = null;
}

$("btn-layout-save").addEventListener("click", () =>
  withBusy($("btn-layout-save"), async () => {
    const res = await window.zuoya.layoutSet(layoutEd.schema);
    if (!res.ok) return setStatus($("layout-status"), res.error, "err");
    setStatus($("layout-status"), "Layout saved.", "ok");
  })
);

$("btn-layout-start").addEventListener("click", () =>
  withBusy($("btn-layout-start"), async () => {
    await window.zuoya.layoutSet(layoutEd.schema);
    const res = await window.zuoya.layoutStart();
    if (!res.ok) return setStatus($("layout-status"), res.error, "err");
    layoutRunningUI(true);
    startLayoutPoll();
    setStatus($("layout-status"), "Streaming your layout to the screen.", "ok");
  })
);

$("btn-layout-stop").addEventListener("click", () =>
  withBusy($("btn-layout-stop"), async () => {
    await window.zuoya.layoutStop();
    stopLayoutPoll();
    layoutRunningUI(false);
    setStatus($("layout-status"), "Layout stopped.", "ok");
  })
);
