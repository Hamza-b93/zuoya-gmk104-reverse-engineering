// Game-reactive lighting: drive the keyboard's RGB from live game state.
// Listens on the same GSI endpoint as game-screen.js, maps each update to a
// lighting patch (src/game-lighting.js), and applies it to the board.
//
//   node game-light.js --game cs2 --print-config   # one-time GSI setup
//   node game-light.js --game cs2                   # listen + drive lighting
//   node game-light.js --game cs2 --low-health 30   # custom low-HP threshold
//
// Latest-wins and de-duplicated: only a changed patch is written, so the board
// isn't flooded. When no rule matches (not in a live game), lighting is left
// untouched — it won't fight your own configuration.
import { homedir } from "node:os";
import {
  createDota2Provider,
  dota2ConfigFile,
  DOTA2_CONFIG_FILENAME,
} from "./src/providers/dota2.js";
import { createCs2Provider, cs2ConfigFile, CS2_CONFIG_FILENAME } from "./src/providers/cs2.js";
import { gameLightingPatch } from "./src/game-lighting.js";
import { setLighting } from "./src/lighting.js";
import { openInterface, USAGE } from "./src/device.js";

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const GAMES = {
  dota2: {
    title: "DOTA 2",
    defaultPort: 3200,
    configFile: dota2ConfigFile,
    createProvider: createDota2Provider,
    configPath: (fn) =>
      `<Steam>/steamapps/common/dota 2 beta/game/dota/cfg/gamestate_integration/${fn}`,
    configFilename: DOTA2_CONFIG_FILENAME,
    launchNote: "Add  -gamestateintegration  to Dota 2 launch options (Properties → General).",
  },
  cs2: {
    title: "CS2",
    defaultPort: 3201,
    configFile: cs2ConfigFile,
    createProvider: createCs2Provider,
    configPath: (fn) =>
      `<Steam>/steamapps/common/Counter-Strike Global Offensive/game/csgo/cfg/${fn}`,
    configFilename: CS2_CONFIG_FILENAME,
    launchNote: "No launch option needed — CS2 auto-loads the config on start.",
  },
};

const gameId = (arg("--game", "cs2") || "").toLowerCase();
const game = GAMES[gameId];
if (!game) {
  console.error(`Unknown --game "${gameId}". Options: ${Object.keys(GAMES).join(", ")}`);
  process.exit(1);
}
const PORT = Number(arg("--port", game.defaultPort));
const lowHealthAt = Number(arg("--low-health", 20));

if (process.argv.includes("--print-config")) {
  console.log(`1) Save this file as:\n   ${game.configPath(game.configFilename)}`);
  console.log(`   (Linux Steam, usually under: ${homedir()}/.steam/steam/...)\n`);
  console.log(game.configFile({ port: PORT }));
  console.log(`2) ${game.launchNote}`);
  console.log(`3) Run:  node game-light.js --game ${gameId}   then start a match.`);
  process.exit(0);
}

// --- Live mode: keep one VIA handle open; reopen on write error (replug). ---
let dev = null;
function ensureDev() {
  if (dev) return dev;
  dev = openInterface(USAGE.VIA);
  return dev;
}
try {
  ensureDev();
} catch (e) {
  console.error(`✗ Can't open the keyboard: ${e.message}`);
  console.error("  Plug it in (wired) and check /dev/hidraw* permissions, then retry.");
  process.exit(2);
}

let lastKey = "";
function apply(gs) {
  const { patch, rule } = gameLightingPatch(gs, { lowHealthAt });
  if (!patch) return; // idle — leave the board alone
  const key = rule + ":" + JSON.stringify(patch);
  if (key === lastKey) return; // de-dupe
  lastKey = key;
  try {
    setLighting(ensureDev(), patch);
    console.log(`→ ${rule}`);
  } catch (e) {
    console.error("write failed (will reopen):", e.message);
    try {
      dev?.close();
    } catch {
      /* ignore */
    }
    dev = null;
  }
}

const provider = game.createProvider({
  port: PORT,
  onUpdate: apply,
  onError: (e) => console.error("GSI parse error:", e.message),
});

console.log(
  `Driving lighting from ${game.title} GSI on http://127.0.0.1:${PORT}/  (low-HP ≤ ${lowHealthAt}%)  Ctrl-C to stop.`
);

function shutdown() {
  console.log("\nstopping…");
  provider.close().finally(() => {
    try {
      dev?.close();
    } catch {
      /* ignore */
    }
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
