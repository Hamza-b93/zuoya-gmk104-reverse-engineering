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
import { GAME_PROVIDERS, GameLightRunner } from "./src/game-light-runner.js";

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const gameId = (arg("--game", "cs2") || "").toLowerCase();
const game = GAME_PROVIDERS[gameId];
if (!game) {
  console.error(`Unknown --game "${gameId}". Options: ${Object.keys(GAME_PROVIDERS).join(", ")}`);
  process.exit(1);
}
const port = Number(arg("--port", game.defaultPort));
const lowHealthAt = Number(arg("--low-health", 20));

if (process.argv.includes("--print-config")) {
  console.log(`1) Save this file as:\n   ${game.configPath(game.configFilename)}`);
  console.log(`   (Linux Steam, usually under: ${homedir()}/.steam/steam/...)\n`);
  console.log(game.configFile({ port }));
  console.log(`2) ${game.launchNote}`);
  console.log(`3) Run:  node game-light.js --game ${gameId}   then start a match.`);
  process.exit(0);
}

const runner = new GameLightRunner();
let shown = 0;
// Echo new log lines as they arrive.
const pump = setInterval(() => {
  const { lines } = runner.read(shown);
  for (const l of lines) {
    shown = l.seq;
    console.log(l.text);
  }
}, 250);

try {
  runner.start({ game: gameId, port, lowHealthAt });
  console.log(
    `Driving lighting from ${game.title} GSI on http://127.0.0.1:${port}/  Ctrl-C to stop.`
  );
} catch (e) {
  clearInterval(pump);
  console.error(`✗ ${e.message}`);
  if (/0xff60|hidraw|not found/i.test(e.message)) {
    console.error("  Plug the keyboard in (wired) and check /dev/hidraw* permissions, then retry.");
  }
  process.exit(2);
}

function shutdown() {
  console.log("\nstopping…");
  clearInterval(pump);
  runner.stop().finally(() => process.exit(0));
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
