// Electron main process. Owns all device I/O (node-hid / sharp run here, never
// in the renderer) and exposes it over a small, typed IPC surface.
import { app, BrowserWindow, ipcMain, dialog } from "electron";
import { fileURLToPath } from "node:url";
import { dirname, join, basename } from "node:path";
import { readFileSync, accessSync, constants as fsConstants } from "node:fs";
import { mkdir, readdir, readFile, writeFile, unlink, copyFile, access } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const execFileP = promisify(execFile);

import {
  describe,
  summarizeConnection,
  configurationAccess,
  setTarget,
  listInterfaces,
} from "./src/device.js";
import { GMK_BOARD, parseViaBoard, describeBoard, unsupportedBoard } from "./src/board.js";
import { detectBoard } from "./src/registry.js";
import {
  withVia,
  getProtocolVersion,
  getLayerCount,
  getBuffer,
  decodeKeycodes,
  readKeymapBuffer,
  writeKeymapBuffer,
  encodeKeycodes,
  setBuffer,
  getMacroCount,
  getMacroBufferSize,
  readMacroBuffer,
  writeMacroBuffer,
  resetMacros,
} from "./src/via.js";
import { decodeMacros, encodeMacros, macrosByteLength, findMacroBindings } from "./src/macros.js";
import {
  getLighting,
  setLighting,
  saveLighting,
  withLighting,
  LIGHTING_EFFECTS,
} from "./src/lighting.js";
import { generateKanataConfig, kanataPermissionHelp } from "./src/kanata.js";
import { KanataRunner } from "./src/kanata-runner.js";
import { GameLightRunner, GAME_PROVIDERS } from "./src/game-light-runner.js";
import { GAME_LIGHTING_RULES } from "./src/game-lighting.js";
import { captureProfile, applyProfile, slugify } from "./src/profiles.js";
import { AutoProfileRunner } from "./src/auto-profile-runner.js";
import { LightScheduleRunner } from "./src/light-schedule-runner.js";
import { GifPlayer } from "./src/gif-player.js";
import { BROWSER_TO_HID } from "./src/hid-keymap.js";
import { LayoutRunner } from "./src/layout-runner.js";
import { renderLayout, ELEMENT_TYPES, BINDINGS } from "./src/layout-canvas.js";
import { layoutSnapshot } from "./src/layout-snapshot.js";
import { svgFrame, svgToPngDataUrl } from "./src/render.js";
import { detectNowPlaying } from "./src/providers/nowplaying.js";
import { buildBackup, parseBackup } from "./src/backup.js";
import { buildBaseline, checkBaseline } from "./src/keymap-baseline.js";
import { keycodeName, KEYCODE_GROUPS, KEYCODE_LABELS } from "./src/keycodes.js";
import { buildLayout, keyOffset } from "./src/layout.js";
import { loadImage, previewDataUrl } from "./src/image.js";
import { uploadImage } from "./src/screen-device.js";
import { listWidgets, widgetPreview } from "./src/widgets.js";
import { WidgetRunner } from "./src/widget-runner.js";
import { stopNotificationMonitor } from "./src/providers/notifications.js";
import { keyboardStatus } from "./src/providers/keyboard-status.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

// The VIA definition lives at the repo root in dev, and is bundled as an
// extraResource when packaged. Try both.
function viaDefPath(file = "ZUOYA-GMK104-USB.json") {
  const candidates = [
    join(__dirname, "..", file), // dev: repo root
    join(process.resourcesPath ?? "", file), // packaged
  ];
  for (const p of candidates) {
    try {
      if (readFileSync(p)) return p;
    } catch {
      /* try next */
    }
  }
  throw new Error(`${file} not found (dev root or packaged resources)`);
}

// The keyboard the app drives: auto-detected via the registry, or a user-loaded
// VIA definition (saved to userData, which takes priority over auto-detect).
let activeBoard = GMK_BOARD;
let savedBoardOverride = false;
const boardFile = () => join(app.getPath("userData"), "active-board.json");

function applyBoard(board) {
  activeBoard = board;
  setTarget(board);
  gmkLayoutCache = undefined;
}

// Parse the bundled GMK definition once; it never changes at runtime.
let gmkLayoutCache;
function getLayout() {
  if (activeBoard.unsupported) {
    const ids = [activeBoard.vendorId, ...activeBoard.productIds]
      .filter((n) => n != null)
      .map((n) => `0x${n.toString(16).padStart(4, "0")}`)
      .join(":");
    throw new Error(
      `Unsupported keyboard ${activeBoard.name} (${ids}). Run "npm run doctor" to add it ` +
        `to the registry, or use "Load keyboard…" with its VIA JSON definition.`
    );
  }
  if (activeBoard.layout) return activeBoard.layout;
  if (!gmkLayoutCache) {
    gmkLayoutCache = buildLayout(
      JSON.parse(readFileSync(viaDefPath(activeBoard.viaFile ?? "ZUOYA-GMK104-USB.json"), "utf8"))
    );
  }
  return gmkLayoutCache;
}

// Detect the connected keyboard and load its registered definition (GMK104 or
// another entry in src/registry.js). Unknown VIA boards become an explicit
// "unsupported" state instead of silently showing the GMK104 layout.
function detectAndApplyBoard({ force = false } = {}) {
  if (savedBoardOverride && !force) return null;
  const det = detectBoard(listInterfaces());
  if (!det) return null;
  let board;
  if (det.entry?.id === "zuoya-gmk104") {
    board = GMK_BOARD;
  } else if (det.entry?.via) {
    try {
      const def = JSON.parse(readFileSync(viaDefPath(det.entry.via), "utf8"));
      board = parseViaBoard(def);
    } catch (err) {
      console.error(`Board definition for ${det.entry.name} failed: ${err.message}`);
      board = unsupportedBoard(det);
    }
  } else {
    board = unsupportedBoard(det);
  }
  applyBoard(board);
  return describeBoard(board);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 980,
    height: 720,
    backgroundColor: "#0b0f17",
    title: "Keeb Control",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false, // preload needs Node's require for the electron bridge
    },
  });
  win.removeMenu();
  win.loadFile(join(__dirname, "renderer", "index.html"));
  return win;
}

// Wrap a handler so the renderer always gets { ok, data } or { ok:false, error }.
function handle(channel, fn) {
  ipcMain.handle(channel, async (_evt, ...args) => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      return { ok: false, error: err?.message ?? String(err) };
    }
  });
}

// --- Device discovery ---
handle("device:list", () => describe());
let lastDeviceKey = null;
handle("device:status", () => {
  const status = summarizeConnection(describe());
  if (status.key !== lastDeviceKey) {
    lastDeviceKey = status.key;
    detectAndApplyBoard(); // hotplug: follow a newly connected board
  }
  return { ...status, ...configurationAccess(status) };
});

// --- Active keyboard (GMK104 or a loaded VIA definition) ---
handle("board:status", () => describeBoard(activeBoard));
handle("board:load", async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: "Load a VIA keyboard definition",
    properties: ["openFile"],
    filters: [{ name: "VIA definition", extensions: ["json"] }],
  });
  if (canceled || filePaths.length === 0) return { canceled: true };
  const def = JSON.parse(await readFile(filePaths[0], "utf8"));
  const board = parseViaBoard(def);
  await mkdir(app.getPath("userData"), { recursive: true });
  await writeFile(boardFile(), JSON.stringify(def, null, 2));
  savedBoardOverride = true;
  applyBoard(board);
  return { canceled: false, board: describeBoard(board) };
});
handle("board:reset", async () => {
  await unlink(boardFile()).catch((err) => {
    if (err.code !== "ENOENT") throw err;
  });
  savedBoardOverride = false;
  applyBoard(GMK_BOARD);
  const detected = detectAndApplyBoard({ force: true });
  return detected ?? describeBoard(activeBoard);
});

async function loadSavedBoard() {
  try {
    applyBoard(parseViaBoard(JSON.parse(await readFile(boardFile(), "utf8"))));
    savedBoardOverride = true;
    return true;
  } catch (err) {
    if (err.code !== "ENOENT") console.error(`Saved keyboard definition ignored: ${err.message}`);
    return false;
  }
}

// --- VIA handshake + top-row keymap read ---
handle("via:handshake", () =>
  withVia((dev) => {
    const row = decodeKeycodes(getBuffer(dev, 0, 28)).map(keycodeName);
    return {
      protocolVersion: getProtocolVersion(dev),
      layerCount: getLayerCount(dev),
      topRow: row,
    };
  })
);

// --- Screen upload: pick → preview → push ---
// Open a file dialog; return the chosen path (no decode yet).
handle("screen:pickFile", async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: "Pick an image for the 240×135 screen",
    properties: ["openFile"],
    filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] }],
  });
  if (canceled || filePaths.length === 0) return { canceled: true };
  return { canceled: false, path: filePaths[0] };
});

// Render the exact 240×135 as a PNG data URL (what the panel will show).
handle("screen:preview", ({ path, fit = "cover", background = "#000000" }) =>
  previewDataUrl(path, { fit, background })
);

// Decode the given file and push it to the screen.
handle("screen:uploadPath", async ({ path, fit = "cover", background = "#000000" }) => {
  const rgb = await loadImage(path, { fit, background });
  const reports = await uploadImage(rgb);
  return { reports, name: path.split(/[\\/]/).pop() };
});

// --- Keymap editor ---
// Static layout + keycode palette (no device needed).
handle("keymap:layout", () => ({
  ...getLayout(),
  palette: KEYCODE_GROUPS,
  labels: KEYCODE_LABELS,
}));

// Read every layer's keycodes into a flat array (layer-major).
handle("keymap:read", () => {
  const { rows, cols } = getLayout();
  return withVia((dev) => {
    const layerCount = getLayerCount(dev);
    const buf = readKeymapBuffer(dev, layerCount * rows * cols * 2);
    return { layerCount, rows, cols, keycodes: decodeKeycodes(buf) };
  });
});

// Write one key (layer,row,col -> 16-bit code) and read it back to confirm.
handle("keymap:writeKey", ({ layer, row, col, code }) => {
  const { rows, cols } = getLayout();
  const offset = keyOffset({ layer, row, col, rows, cols });
  return withVia((dev) => {
    setBuffer(dev, offset, [(code >> 8) & 0xff, code & 0xff]);
    const back = getBuffer(dev, offset, 2);
    const confirmed = (back[0] << 8) | back[1];
    return { code: confirmed, label: keycodeName(confirmed), ok: confirmed === code };
  });
});

// --- Keymap baseline + reset ---
const baselinePath = () => join(app.getPath("userData"), "keymap-baseline.json");

async function readBaseline() {
  try {
    return JSON.parse(await readFile(baselinePath(), "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return null;
    throw err;
  }
}

handle("keymap:baselineInfo", async () => {
  const b = await readBaseline();
  return b ? { saved: true, created: b.created } : { saved: false };
});

// Snapshot the current keymap (all layers, no lighting) as the reset target.
handle("keymap:saveBaseline", async () => {
  const { rows, cols } = getLayout();
  const baseline = withVia((dev) => {
    const layerCount = getLayerCount(dev);
    const keymap = decodeKeycodes(readKeymapBuffer(dev, layerCount * rows * cols * 2));
    return buildBaseline(keymap, { rows, cols, layerCount });
  });
  await writeFile(baselinePath(), JSON.stringify(baseline, null, 2));
  return { created: baseline.created, keys: baseline.keymap.length };
});

// Write the saved baseline back to the keyboard and read it again to confirm.
handle("keymap:resetToBaseline", async () => {
  const baseline = await readBaseline();
  if (!baseline) throw new Error("No baseline saved yet. Save one first.");
  const { rows, cols } = getLayout();
  const keymap = checkBaseline(baseline, { rows, cols });
  return withVia((dev) => {
    writeKeymapBuffer(dev, encodeKeycodes(keymap));
    const back = decodeKeycodes(readKeymapBuffer(dev, keymap.length * 2));
    return { keys: keymap.length, verified: back.every((c, i) => c === keymap[i]) };
  });
});

// --- Dynamic macros ---
// Read the macro count + buffer, decoded into editable step lists. If the stock
// firmware doesn't implement the macro commands, report that instead of failing.
// Also scan the keymap layers for keys bound to macro keycodes so the UI can
// show which key triggers each macro.
handle("macros:read", () => {
  let rows = 0;
  let cols = 0;
  try {
    ({ rows, cols } = getLayout());
  } catch {
    /* layout unavailable: still return the macros, bindings stay empty */
  }
  return withVia((dev) => {
    let count, size;
    try {
      count = getMacroCount(dev);
      size = getMacroBufferSize(dev);
    } catch (e) {
      return { supported: false, reason: e.message };
    }
    if (!count || !size)
      return { supported: false, reason: "This firmware exposes no macro slots." };
    const buf = readMacroBuffer(dev, size);
    const macros = decodeMacros(buf, count);
    let bindings = [];
    let ignoredBindings = [];
    let keymapError = null;
    if (rows && cols) {
      try {
        const layerCount = getLayerCount(dev);
        const keycodes = decodeKeycodes(readKeymapBuffer(dev, layerCount * rows * cols * 2));
        const found = findMacroBindings(keycodes, { rows, cols, layerCount, count });
        bindings = found.bindings;
        ignoredBindings = found.ignored;
      } catch (e) {
        keymapError = e.message;
      }
    }
    return {
      supported: true,
      count,
      size,
      used: macrosUsed(buf, count),
      macros,
      bindings,
      ignoredBindings,
      keymapError,
    };
  });
});

// Encode + write the macro set; refuse if it overflows the device buffer.
handle("macros:write", ({ macros }) =>
  withVia((dev) => {
    const size = getMacroBufferSize(dev);
    const need = macrosByteLength(macros);
    if (need > size)
      throw new Error(`Macros need ${need} bytes but the buffer is ${size}. Shorten them.`);
    const buf = Buffer.alloc(size); // zero-filled: clears trailing old data
    encodeMacros(macros).copy(buf);
    writeMacroBuffer(dev, buf);
    return { used: need, size };
  })
);

handle("macros:reset", () =>
  withVia((dev) => {
    resetMacros(dev);
    const count = getMacroCount(dev);
    return { count };
  })
);

// Bytes consumed up to and including the last macro's terminator.
function macrosUsed(buf, count) {
  let seen = 0;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0 && ++seen === count) return i + 1;
  }
  return buf.length;
}

// --- RGB lighting (VIA custom channel 3: global effect/brightness/speed/color) ---
// The firmware's real effect catalog (from the bundled VIA JSON), so the UI's
// dropdown matches the board instead of conventional QMK indices.
handle("lighting:effects", () => LIGHTING_EFFECTS);
handle("lighting:read", () => withLighting((dev) => getLighting(dev)));

// Apply a subset of {brightness, effect, speed, hue, sat} live (not persisted).
handle("lighting:set", (patch) => withLighting((dev) => ({ written: setLighting(dev, patch) })));

// Persist the current lighting to the keyboard's flash.
handle("lighting:save", () =>
  withLighting((dev) => {
    saveLighting(dev);
    return { saved: true };
  })
);

// --- Profiles (save/load the full keymap + lighting) ---
function profilesDir() {
  return join(app.getPath("userData"), "profiles");
}

async function listProfiles() {
  const dir = profilesDir();
  await mkdir(dir, { recursive: true });
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json"));
  const out = [];
  for (const file of files) {
    try {
      const p = JSON.parse(await readFile(join(dir, file), "utf8"));
      out.push({
        file,
        name: p.name ?? file.replace(/\.json$/, ""),
        created: p.created ?? null,
        layerCount: p.device?.layerCount ?? null,
        hasLighting: !!p.lighting,
      });
    } catch {
      out.push({ file, name: file.replace(/\.json$/, ""), created: null, broken: true });
    }
  }
  out.sort((a, b) => String(b.created).localeCompare(String(a.created)));
  return out;
}

handle("profiles:list", () => listProfiles());

// Capture the current device state into a new profile file.
handle("profiles:save", async ({ name }) => {
  const { rows, cols } = getLayout();
  const profile = withVia((dev) => captureProfile(dev, { rows, cols }, { name }));
  const dir = profilesDir();
  await mkdir(dir, { recursive: true });
  const file = `${slugify(name)}.json`;
  await writeFile(join(dir, file), JSON.stringify(profile, null, 2));
  return { file, profiles: await listProfiles() };
});

// Write a saved profile back to the keyboard.
handle("profiles:apply", async ({ file }) => {
  const { rows, cols } = getLayout();
  const profile = JSON.parse(await readFile(join(profilesDir(), basename(file)), "utf8"));
  const result = withVia((dev) => applyProfile(dev, profile, { rows, cols }));
  return { name: profile.name, ...result };
});

handle("profiles:delete", async ({ file }) => {
  await unlink(join(profilesDir(), basename(file)));
  return { profiles: await listProfiles() };
});

// Export a profile to a user-chosen location.
handle("profiles:export", async ({ file }) => {
  const src = join(profilesDir(), basename(file));
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: "Export profile",
    defaultPath: basename(file),
    filters: [{ name: "Keeb Control profile", extensions: ["json"] }],
  });
  if (canceled || !filePath) return { canceled: true };
  await copyFile(src, filePath);
  return { canceled: false, path: filePath };
});

// Import a profile file into the profiles directory (validated on apply).
handle("profiles:import", async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: "Import a Keeb Control profile",
    properties: ["openFile"],
    filters: [{ name: "Keeb Control profile", extensions: ["json"] }],
  });
  if (canceled || filePaths.length === 0) return { canceled: true };
  const parsed = JSON.parse(await readFile(filePaths[0], "utf8"));
  if (parsed.schema !== "keeb-control/profile") throw new Error("Not a Keeb Control profile file.");
  const dir = profilesDir();
  await mkdir(dir, { recursive: true });
  const file = `${slugify(parsed.name ?? basename(filePaths[0], ".json"))}.json`;
  await writeFile(join(dir, file), JSON.stringify(parsed, null, 2));
  return { canceled: false, file, profiles: await listProfiles() };
});

// Back up every saved profile plus a snapshot of the connected keyboard (if one
// is connected, so an unconnected backup still works for the library alone).
handle("backup:export", async () => {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: "Back up Keeb Control",
    defaultPath: `keeb-control-backup-${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: "Keeb Control backup", extensions: ["json"] }],
  });
  if (canceled || !filePath) return { canceled: true };

  const dir = profilesDir();
  await mkdir(dir, { recursive: true });
  const profiles = [];
  for (const { file } of await listProfiles()) {
    try {
      profiles.push(JSON.parse(await readFile(join(dir, file), "utf8")));
    } catch {
      // Skip unreadable library entries rather than failing the whole backup.
    }
  }

  let liveIncluded = false;
  try {
    const { rows, cols } = getLayout();
    const snapshot = withVia((dev) =>
      captureProfile(dev, { rows, cols }, { name: "Device snapshot" })
    );
    profiles.push(snapshot);
    liveIncluded = true;
  } catch {
    // Keyboard not connected: back up the library only.
  }

  const bundle = buildBackup({ profiles });
  await writeFile(filePath, JSON.stringify(bundle, null, 2));
  return { canceled: false, path: filePath, count: profiles.length, liveIncluded };
});

// Restore a backup into the profile library. Never writes to the keyboard;
// use Apply on a restored profile to do that.
handle("backup:import", async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog({
    title: "Restore a Keeb Control backup",
    properties: ["openFile"],
    filters: [{ name: "Keeb Control backup", extensions: ["json"] }],
  });
  if (canceled || filePaths.length === 0) return { canceled: true };
  const profiles = parseBackup(JSON.parse(await readFile(filePaths[0], "utf8")));

  const dir = profilesDir();
  await mkdir(dir, { recursive: true });
  for (const profile of profiles) {
    const file = await uniqueProfileFile(dir, profile.name);
    await writeFile(join(dir, file), JSON.stringify(profile, null, 2));
  }
  return { canceled: false, restored: profiles.length, profiles: await listProfiles() };
});

// Pick a profile file name that doesn't overwrite an existing profile.
async function uniqueProfileFile(dir, name) {
  const base = slugify(name) || "profile";
  let file = `${base}.json`;
  for (let n = 2; ; n++) {
    try {
      await access(join(dir, file));
      file = `${base}-${n}.json`;
    } catch {
      return file;
    }
  }
}

// Generate a .kbd config from the physical layout + the current layer-0 keymap.
handle("kanata:generate", () => {
  const { rows, cols, keys, name } = getLayout();
  const codes = withVia((dev) => decodeKeycodes(readKeymapBuffer(dev, rows * cols * 2)));
  const keyList = keys.map((k) => ({
    x: k.x,
    y: k.y,
    row: k.row,
    col: k.col,
    code: codes[k.row * cols + k.col] ?? 0,
  }));
  return generateKanataConfig(keyList, { name });
});

// Is kanata installed, and can we reach /dev/uinput? (Read-only check.)
handle("kanata:detect", async () => {
  let installed = false,
    version = null;
  try {
    const { stdout } = await execFileP("kanata", ["--version"], { timeout: 4000 });
    installed = true;
    version = stdout.trim().split("\n")[0];
  } catch {
    /* not on PATH */
  }
  let uinput = false;
  try {
    accessSync("/dev/uinput", fsConstants.W_OK);
    uinput = true;
  } catch {
    /* no access */
  }
  return {
    installed,
    version,
    uinput,
    help: kanataPermissionHelp({ installed, uinput, platform: process.platform }),
  };
});

// Write the generated config to a user-chosen .kbd file.
handle("kanata:save", async ({ config }) => {
  const { canceled, filePath } = await dialog.showSaveDialog({
    title: "Save Kanata config",
    defaultPath: "zuoya-gmk104.kbd",
    filters: [{ name: "Kanata config", extensions: ["kbd"] }],
  });
  if (canceled || !filePath) return { canceled: true };
  await writeFile(filePath, config);
  return { canceled: false, path: filePath };
});

// Run kanata on the config in the editor. The config is written to the app's
// data folder first, so no file dialog is needed.
const kanataRunner = new KanataRunner();
handle("kanata:start", async ({ config }) => {
  if (!config?.trim()) throw new Error("Nothing to run — generate a config first.");
  const dir = join(app.getPath("userData"), "kanata");
  await mkdir(dir, { recursive: true });
  const cfgPath = join(dir, "current.kbd");
  await writeFile(cfgPath, config);
  return kanataRunner.start(cfgPath);
});
handle("kanata:stop", () => kanataRunner.stop());
handle("kanata:logs", ({ since } = {}) => kanataRunner.read(since ?? 0));

// --- Game-reactive lighting ---
const gameLightRunner = new GameLightRunner();
// Static info for the UI: the games we support + the rule catalog.
handle("gameLight:info", () => ({
  games: Object.entries(GAME_PROVIDERS).map(([id, g]) => ({
    id,
    title: g.title,
    defaultPort: g.defaultPort,
    configPath: g.configPath(g.configFilename),
    launchNote: g.launchNote,
    configText: g.configFile({ port: g.defaultPort }),
  })),
  rules: GAME_LIGHTING_RULES.map((r) => ({ id: r.id, label: r.label })),
}));
handle("gameLight:start", ({ game, lowHealthAt, enabled } = {}) =>
  gameLightRunner.start({ game, lowHealthAt, enabled })
);
handle("gameLight:stop", () => gameLightRunner.stop());
handle("gameLight:status", ({ since } = {}) => gameLightRunner.read(since ?? 0));

// --- Auto-profile switching (apply a saved profile based on the running game) ---
function autoProfilePath() {
  return join(app.getPath("userData"), "auto-profile.json");
}
async function loadAutoMapping() {
  try {
    return JSON.parse(await readFile(autoProfilePath(), "utf8"));
  } catch {
    return {};
  }
}
async function applyProfileFile(file) {
  const { rows, cols } = getLayout();
  const profile = JSON.parse(await readFile(join(profilesDir(), basename(file)), "utf8"));
  return withVia((dev) => applyProfile(dev, profile, { rows, cols }));
}
const autoProfileRunner = new AutoProfileRunner({ apply: applyProfileFile });

handle("autoProfile:info", async () => ({
  mapping: await loadAutoMapping(),
  profiles: await listProfiles(),
  running: autoProfileRunner.status.running,
}));
// One-shot: what game is running right now (so the UI can "map current game").
handle("autoProfile:detect", () => {
  const d = detectNowPlaying();
  return d && d.id != null ? { id: d.id, name: d.name } : null;
});
handle("autoProfile:setMapping", async ({ mapping } = {}) => {
  const m = mapping ?? {};
  await mkdir(dirname(autoProfilePath()), { recursive: true });
  await writeFile(autoProfilePath(), JSON.stringify(m, null, 2));
  if (autoProfileRunner.status.running) autoProfileRunner.mapping = m;
  return { mapping: m };
});
handle("autoProfile:start", async ({ intervalMs } = {}) => {
  const mapping = await loadAutoMapping();
  return autoProfileRunner.start({ mapping, intervalMs: intervalMs ?? 5000 });
});
handle("autoProfile:stop", () => autoProfileRunner.stop());
handle("autoProfile:status", ({ since } = {}) => autoProfileRunner.read(since ?? 0));

// Browser KeyboardEvent.code → HID usage, for the macro recorder (one-time load).
handle("macros:hidKeymap", () => BROWSER_TO_HID);

// --- Lighting schedule (apply a lighting patch at times of day) ---
function lightSchedulePath() {
  return join(app.getPath("userData"), "light-schedule.json");
}
async function loadSchedule() {
  try {
    const data = JSON.parse(await readFile(lightSchedulePath(), "utf8"));
    return Array.isArray(data.slots) ? data.slots : [];
  } catch {
    return [];
  }
}
const lightScheduleRunner = new LightScheduleRunner();

handle("lightSchedule:get", async () => ({
  slots: await loadSchedule(),
  running: lightScheduleRunner.status.running,
}));
handle("lightSchedule:set", async ({ slots } = {}) => {
  const list = Array.isArray(slots) ? slots : [];
  await mkdir(dirname(lightSchedulePath()), { recursive: true });
  await writeFile(lightSchedulePath(), JSON.stringify({ slots: list }, null, 2));
  if (lightScheduleRunner.status.running) lightScheduleRunner.slots = list;
  return { slots: list };
});
handle("lightSchedule:start", async () => {
  const slots = await loadSchedule();
  return lightScheduleRunner.start({ slots });
});
handle("lightSchedule:stop", () => lightScheduleRunner.stop());
handle("lightSchedule:status", ({ since } = {}) => lightScheduleRunner.read(since ?? 0));

// --- Animated GIF playback (streamed to the screen) ---
const gifPlayer = new GifPlayer();
handle("gif:dataUrl", async ({ path } = {}) => {
  const buf = await readFile(path);
  return { dataUrl: `data:image/gif;base64,${buf.toString("base64")}` };
});
handle("gif:play", async ({ path, fit = "cover" } = {}) => {
  widgetRunner.stop(); // the screen shows one thing at a time
  layoutRunner.stop();
  rememberScreenWidget(null);
  return gifPlayer.start(path, { fit });
});
handle("gif:stop", () => gifPlayer.stop());
handle("gif:status", () => gifPlayer.status);

// --- Custom screen layouts (user-designed, data-bound) ---
function layoutPath() {
  return join(app.getPath("userData"), "layout.json");
}
const DEFAULT_LAYOUT = {
  background: "#0b0f17",
  elements: [
    { type: "time", x: 90, y: 42, size: 26, color: "#e6ecf5" },
    { type: "date", x: 90, y: 64, size: 12, color: "#8aa0bd" },
    { type: "meter", x: 30, y: 104, w: 120, h: 12, binding: "cpu", color: "#5b9dff", label: "CPU" },
    { type: "meter", x: 30, y: 140, w: 120, h: 12, binding: "mem", color: "#5bd1a0", label: "MEM" },
  ],
};
async function loadLayout() {
  try {
    return JSON.parse(await readFile(layoutPath(), "utf8"));
  } catch {
    return DEFAULT_LAYOUT;
  }
}
const layoutRunner = new LayoutRunner();
handle("layout:info", () => ({ elementTypes: ELEMENT_TYPES, bindings: BINDINGS }));
handle("layout:get", async () => ({
  schema: await loadLayout(),
  running: layoutRunner.status.running,
}));
handle("layout:set", async ({ schema } = {}) => {
  const s = schema ?? DEFAULT_LAYOUT;
  await mkdir(dirname(layoutPath()), { recursive: true });
  await writeFile(layoutPath(), JSON.stringify(s, null, 2));
  if (layoutRunner.status.running) layoutRunner.schema = s;
  return { schema: s };
});
handle("layout:preview", async ({ schema } = {}) => ({
  dataUrl: await svgToPngDataUrl(
    svgFrame(renderLayout(schema ?? {}, layoutSnapshot()), {
      background: schema?.background || "#0b0f17",
    })
  ),
}));
handle("layout:start", async () => {
  widgetRunner.stop();
  gifPlayer.stop();
  rememberScreenWidget(null);
  const schema = await loadLayout();
  return layoutRunner.start({ schema });
});
handle("layout:stop", () => layoutRunner.stop());
handle("layout:status", () => layoutRunner.status);

// --- App settings (small JSON in userData; read synchronously for the render
// tick, saved async on change). ---
const settingsFile = () => join(app.getPath("userData"), "settings.json");
let settings = { keyboardStatusBar: false, screenWidget: null };
function loadSettings() {
  try {
    settings = { ...settings, ...JSON.parse(readFileSync(settingsFile(), "utf8")) };
  } catch {
    /* no file yet — defaults */
  }
}
async function saveSettings() {
  await mkdir(app.getPath("userData"), { recursive: true });
  await writeFile(settingsFile(), JSON.stringify(settings, null, 2));
}
// Remember which widget is streaming so a launch resumes it (the panel has no
// RTC — it only updates while something is pushing frames). null = stopped.
function rememberScreenWidget(id) {
  if (settings.screenWidget === id) return;
  settings = { ...settings, screenWidget: id };
  saveSettings().catch((e) => console.error("save settings:", e.message));
}
handle("settings:get", () => settings);
handle("settings:set", async (patch) => {
  settings = { ...settings, ...(patch ?? {}) };
  await saveSettings();
  return settings;
});

// The keyboard status to overlay on widgets, or null when the bar is off.
function currentStatusBar() {
  if (!settings.keyboardStatusBar) return null;
  return keyboardStatus(summarizeConnection(describe()));
}

// --- Screen widgets (live content) ---
const widgetRunner = new WidgetRunner({ statusBar: currentStatusBar });
handle("widgets:list", () => listWidgets());
handle("widgets:preview", ({ id }) => widgetPreview(id, { statusBar: currentStatusBar() }));
handle("widgets:status", () => widgetRunner.status);
handle("widgets:start", ({ id }) => {
  gifPlayer.stop(); // free the screen from any GIF first
  layoutRunner.stop();
  const st = widgetRunner.start(id);
  rememberScreenWidget(id);
  return st;
});
handle("widgets:stop", () => {
  rememberScreenWidget(null);
  return widgetRunner.stop();
});

// Resume the last streaming widget on launch (e.g. the clock keeps ticking on
// the panel as soon as the app opens, instead of freezing on an old frame).
function resumeScreenWidget() {
  const id = settings.screenWidget;
  if (!id) return;
  try {
    widgetRunner.start(id);
    console.log(`Resumed screen widget "${id}".`);
  } catch (e) {
    console.error(`Could not resume screen widget "${id}": ${e.message}`);
    rememberScreenWidget(null);
  }
}

app.whenReady().then(async () => {
  loadSettings();
  const hadSavedBoard = await loadSavedBoard();
  if (!hadSavedBoard) detectAndApplyBoard();
  resumeScreenWidget();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", () => {
  widgetRunner.stop();
  kanataRunner.stop();
  stopNotificationMonitor(); // kill the dbus-monitor eavesdropper
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
