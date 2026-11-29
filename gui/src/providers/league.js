// League of Legends "Live Client Data" provider. Unlike the Source GSI games
// (which PUSH to a local server), the League client SERVES its state at
// https://127.0.0.1:2999/liveclientdata/allgamedata while you're in a match, so
// this provider POLLS it. No config file and no launch option — it just works
// when a game is running. The endpoint uses a self-signed cert (Riot's local
// "riotgames.pem"), so TLS verification is disabled for localhost only.
//
// parseLeague() is pure (testable without the client). createLeagueProvider()
// runs the poll loop. The normalized shape matches the other providers' fields
// (health/maxHealth, team, kills/deaths/assists) so it feeds both the screen
// game-stats widget and the game-reactive lighting mapper (low-health, etc.).
import https from "node:https";

export const LEAGUE_PORT = 2999;
const LEAGUE_PATH = "/liveclientdata/allgamedata";

// Normalize the allgamedata payload into a stable GameState shape.
export function parseLeague(body) {
  const data = body ?? {};
  const active = data.activePlayer ?? null;
  const name = active?.summonerName ?? null;
  const me = Array.isArray(data.allPlayers)
    ? (data.allPlayers.find((p) => p.summonerName === name) ?? null)
    : null;
  const cs = active?.championStats ?? {};
  const scores = me?.scores ?? {};
  const gt = data.gameData?.gameTime;

  return {
    provider: "league",
    inGame: typeof gt === "number" && gt > 0,
    hasPlayer: active != null,
    summoner: name,
    champion: me?.championName ?? null,
    team: me?.team ?? null, // "ORDER" | "CHAOS"
    level: num(active?.level),
    gold: num(active?.currentGold),
    health: num(cs.currentHealth),
    maxHealth: num(cs.maxHealth),
    kills: num(scores.kills),
    deaths: num(scores.deaths),
    assists: num(scores.assists),
    creepScore: num(scores.creepScore),
    gameTime: num(gt),
    mapName: typeof data.gameData?.mapName === "string" ? data.gameData.mapName : null,
  };
}

function num(v) {
  return typeof v === "number" ? v : null;
}

// Poll the Live Client Data endpoint. Returns { close }. onUpdate(gs) fires on
// each successful read; onError(err) fires for transport/parse problems (which
// are normal when no game is running — the port is simply closed then).
export function createLeagueProvider({ intervalMs = 1000, onUpdate, onError } = {}) {
  // localhost self-signed cert → don't verify. Scope: 127.0.0.1:2999 only.
  const agent = new https.Agent({ rejectUnauthorized: false });

  function poll() {
    const req = https.get(
      { host: "127.0.0.1", port: LEAGUE_PORT, path: LEAGUE_PATH, agent, timeout: 1500 },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          onError?.(new Error(`HTTP ${res.statusCode}`));
          return;
        }
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (raw += c));
        res.on("end", () => {
          try {
            onUpdate?.(parseLeague(JSON.parse(raw)));
          } catch (e) {
            onError?.(e);
          }
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    // Connection refused when not in a game — expected, report quietly.
    req.on("error", (e) => onError?.(e));
  }

  poll();
  const timer = setInterval(poll, intervalMs);
  return {
    close: () =>
      new Promise((r) => {
        clearInterval(timer);
        r();
      }),
  };
}
