// Runs game-reactive lighting in-process: owns a GSI provider + an open VIA
// handle, maps each update to a lighting patch (game-lighting.js), and applies
// it latest-wins + de-duped. Keeps a bounded, sequence-numbered log so the GUI
// can poll with read(since), mirroring KanataRunner. The device open and the
// lighting apply are injectable (and the provider map) so tests can drive it
// without real hardware or a real socket.
import { gameLightingPatch } from "./game-lighting.js";
import { setLighting } from "./lighting.js";
import { openInterface, USAGE } from "./device.js";
import { createDota2Provider, dota2ConfigFile, DOTA2_CONFIG_FILENAME } from "./providers/dota2.js";
import { createCs2Provider, cs2ConfigFile, CS2_CONFIG_FILENAME } from "./providers/cs2.js";
import { createLeagueProvider, LEAGUE_PORT } from "./providers/league.js";

// The games we can drive lighting from, with their one-time GSI setup info.
export const GAME_PROVIDERS = {
  dota2: {
    title: "Dota 2",
    defaultPort: 3200,
    createProvider: createDota2Provider,
    configFile: dota2ConfigFile,
    configFilename: DOTA2_CONFIG_FILENAME,
    configPath: (fn) =>
      `<Steam>/steamapps/common/dota 2 beta/game/dota/cfg/gamestate_integration/${fn}`,
    launchNote: "Add  -gamestateintegration  to Dota 2 launch options (Properties → General).",
  },
  cs2: {
    title: "CS2",
    defaultPort: 3201,
    createProvider: createCs2Provider,
    configFile: cs2ConfigFile,
    configFilename: CS2_CONFIG_FILENAME,
    configPath: (fn) =>
      `<Steam>/steamapps/common/Counter-Strike Global Offensive/game/csgo/cfg/${fn}`,
    launchNote: "No launch option needed — CS2 auto-loads the config on start.",
  },
  league: {
    title: "League of Legends",
    defaultPort: LEAGUE_PORT,
    createProvider: createLeagueProvider,
    configFile: () =>
      "No setup needed — the League client serves live data automatically during a match.",
    configFilename: "",
    configPath: () => "(no file needed — works automatically)",
    launchNote: "Nothing to install. Low-health and in-game cues work; team colors are CS-only.",
  },
};

const MAX_LINES = 200;

export class GameLightRunner {
  constructor({ open, apply, providers } = {}) {
    this._open = open ?? (() => openInterface(USAGE.VIA));
    this._apply = apply ?? setLighting;
    this._providers = providers ?? GAME_PROVIDERS;
    this.provider = null;
    this.dev = null;
    this.cfg = null; // { game, port, lowHealthAt, enabled }
    this.rule = null;
    this.lastError = null;
    this.lastKey = "";
    this.lines = [];
    this.seq = 0;
  }

  get status() {
    return {
      running: this.provider !== null,
      game: this.cfg?.game ?? null,
      port: this.cfg?.port ?? null,
      rule: this.rule,
      lastError: this.lastError,
      seq: this.seq,
    };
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

  // One GSI update → at most one lighting write.
  handleUpdate(gs) {
    const { patch, rule } = gameLightingPatch(gs, {
      lowHealthAt: this.cfg.lowHealthAt,
      enabled: this.cfg.enabled,
    });
    this.rule = rule;
    if (!patch) return; // idle — leave the user's lighting alone
    const key = rule + ":" + JSON.stringify(patch);
    if (key === this.lastKey) return; // de-dupe
    this.lastKey = key;
    try {
      this._apply(this.ensureDev(), patch);
      this.log(`→ ${rule}`);
    } catch (e) {
      this.lastError = e.message;
      this.log(`write failed (will reopen): ${e.message}`);
      try {
        this.dev?.close();
      } catch {
        /* ignore */
      }
      this.dev = null;
    }
  }

  start({ game, port, lowHealthAt = 20, enabled = null } = {}) {
    if (this.provider) throw new Error("Game lighting is already running.");
    const g = this._providers[game];
    if (!g) throw new Error(`Unknown game "${game}".`);
    this.cfg = { game, port: port ?? g.defaultPort, lowHealthAt, enabled };
    this.rule = null;
    this.lastError = null;
    this.lastKey = "";
    // Open the device eagerly so a permission/connection error surfaces now.
    this.ensureDev();
    this.provider = g.createProvider({
      port: this.cfg.port,
      onUpdate: (gs) => this.handleUpdate(gs),
      onError: (e) => {
        this.lastError = e.message;
        this.log(`GSI parse error: ${e.message}`);
      },
    });
    this.log(`listening for ${g.title} GSI on :${this.cfg.port} (low-HP ≤ ${lowHealthAt}%)`);
    return this.status;
  }

  async stop() {
    const p = this.provider;
    this.provider = null;
    if (p) await p.close().catch(() => {});
    try {
      this.dev?.close();
    } catch {
      /* ignore */
    }
    this.dev = null;
    this.rule = null;
    this.log("stopped");
    return this.status;
  }

  read(since = 0) {
    return { ...this.status, lines: this.lines.filter((l) => l.seq > since) };
  }
}
