// Preload: the only bridge between the sandboxed renderer and the main process.
// Exposes a minimal, explicit API on window.zuoya — no raw ipcRenderer, no Node.
const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("zuoya", {
  listDevices: () => ipcRenderer.invoke("device:list"),
  deviceStatus: () => ipcRenderer.invoke("device:status"),
  boardStatus: () => ipcRenderer.invoke("board:status"),
  boardLoad: () => ipcRenderer.invoke("board:load"),
  boardReset: () => ipcRenderer.invoke("board:reset"),
  viaHandshake: () => ipcRenderer.invoke("via:handshake"),
  // Screen: pick → preview → push
  pickFile: () => ipcRenderer.invoke("screen:pickFile"),
  screenPreview: (opts) => ipcRenderer.invoke("screen:preview", opts),
  uploadPath: (opts) => ipcRenderer.invoke("screen:uploadPath", opts),
  // Resolve the absolute path of a dropped File (Electron webUtils).
  pathForFile: (file) => webUtils.getPathForFile(file),
  keymapLayout: () => ipcRenderer.invoke("keymap:layout"),
  keymapRead: () => ipcRenderer.invoke("keymap:read"),
  keymapWriteKey: (edit) => ipcRenderer.invoke("keymap:writeKey", edit),
  keymapBaselineInfo: () => ipcRenderer.invoke("keymap:baselineInfo"),
  keymapSaveBaseline: () => ipcRenderer.invoke("keymap:saveBaseline"),
  keymapResetToBaseline: () => ipcRenderer.invoke("keymap:resetToBaseline"),
  // Dynamic macros
  macrosRead: () => ipcRenderer.invoke("macros:read"),
  macrosWrite: (macros) => ipcRenderer.invoke("macros:write", { macros }),
  macrosReset: () => ipcRenderer.invoke("macros:reset"),
  // Kanata (host-side remapping config)
  kanataGenerate: () => ipcRenderer.invoke("kanata:generate"),
  kanataDetect: () => ipcRenderer.invoke("kanata:detect"),
  kanataSave: (config) => ipcRenderer.invoke("kanata:save", { config }),
  kanataStart: (config) => ipcRenderer.invoke("kanata:start", { config }),
  kanataStop: () => ipcRenderer.invoke("kanata:stop"),
  kanataLogs: (since) => ipcRenderer.invoke("kanata:logs", { since }),
  // RGB lighting (global effect/brightness/speed/color)
  lightingEffects: () => ipcRenderer.invoke("lighting:effects"),
  lightingRead: () => ipcRenderer.invoke("lighting:read"),
  lightingSet: (patch) => ipcRenderer.invoke("lighting:set", patch),
  lightingSave: () => ipcRenderer.invoke("lighting:save"),
  // Game-reactive lighting (GSI → lighting patches)
  gameLightInfo: () => ipcRenderer.invoke("gameLight:info"),
  gameLightStart: (opts) => ipcRenderer.invoke("gameLight:start", opts),
  gameLightStop: () => ipcRenderer.invoke("gameLight:stop"),
  gameLightStatus: (since) => ipcRenderer.invoke("gameLight:status", { since }),
  // Lighting schedule (apply lighting at times of day)
  lightScheduleGet: () => ipcRenderer.invoke("lightSchedule:get"),
  lightScheduleSet: (slots) => ipcRenderer.invoke("lightSchedule:set", { slots }),
  lightScheduleStart: () => ipcRenderer.invoke("lightSchedule:start"),
  lightScheduleStop: () => ipcRenderer.invoke("lightSchedule:stop"),
  lightScheduleStatus: (since) => ipcRenderer.invoke("lightSchedule:status", { since }),
  // Profiles (keymap + lighting snapshots)
  profilesList: () => ipcRenderer.invoke("profiles:list"),
  profilesSave: (name) => ipcRenderer.invoke("profiles:save", { name }),
  profilesApply: (file) => ipcRenderer.invoke("profiles:apply", { file }),
  profilesDelete: (file) => ipcRenderer.invoke("profiles:delete", { file }),
  profilesExport: (file) => ipcRenderer.invoke("profiles:export", { file }),
  profilesImport: () => ipcRenderer.invoke("profiles:import"),
  // Auto-profile switching (apply a profile based on the running game)
  autoProfileInfo: () => ipcRenderer.invoke("autoProfile:info"),
  autoProfileDetect: () => ipcRenderer.invoke("autoProfile:detect"),
  autoProfileSetMapping: (mapping) => ipcRenderer.invoke("autoProfile:setMapping", { mapping }),
  autoProfileStart: (intervalMs) => ipcRenderer.invoke("autoProfile:start", { intervalMs }),
  autoProfileStop: () => ipcRenderer.invoke("autoProfile:stop"),
  autoProfileStatus: (since) => ipcRenderer.invoke("autoProfile:status", { since }),
  backupExport: () => ipcRenderer.invoke("backup:export"),
  backupImport: () => ipcRenderer.invoke("backup:import"),
  // Macro recorder: browser key → HID usage map (one-time fetch)
  macrosHidKeymap: () => ipcRenderer.invoke("macros:hidKeymap"),
  // Animated GIF playback (streamed to the screen)
  gifDataUrl: (path) => ipcRenderer.invoke("gif:dataUrl", { path }),
  gifPlay: (path, fit) => ipcRenderer.invoke("gif:play", { path, fit }),
  gifStop: () => ipcRenderer.invoke("gif:stop"),
  gifStatus: () => ipcRenderer.invoke("gif:status"),
  // Custom screen layouts (user-designed, data-bound)
  layoutInfo: () => ipcRenderer.invoke("layout:info"),
  layoutGet: () => ipcRenderer.invoke("layout:get"),
  layoutSet: (schema) => ipcRenderer.invoke("layout:set", { schema }),
  layoutPreview: (schema) => ipcRenderer.invoke("layout:preview", { schema }),
  layoutStart: () => ipcRenderer.invoke("layout:start"),
  layoutStop: () => ipcRenderer.invoke("layout:stop"),
  layoutStatus: () => ipcRenderer.invoke("layout:status"),
  // Live screen widgets
  widgetsList: () => ipcRenderer.invoke("widgets:list"),
  widgetsPreview: (id) => ipcRenderer.invoke("widgets:preview", { id }),
  widgetsStatus: () => ipcRenderer.invoke("widgets:status"),
  widgetsStart: (id) => ipcRenderer.invoke("widgets:start", { id }),
  widgetsStop: () => ipcRenderer.invoke("widgets:stop"),
  // App settings
  settingsGet: () => ipcRenderer.invoke("settings:get"),
  settingsSet: (patch) => ipcRenderer.invoke("settings:set", patch),
});
