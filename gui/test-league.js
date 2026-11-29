// Offline tests for the League Live Client Data parser (pure; no client, no TLS).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLeague } from "./src/providers/league.js";

const sample = {
  activePlayer: {
    summonerName: "Faker",
    level: 11,
    currentGold: 1234,
    championStats: { currentHealth: 300, maxHealth: 1500 },
  },
  allPlayers: [
    {
      summonerName: "Faker",
      championName: "Ahri",
      team: "ORDER",
      scores: { kills: 5, deaths: 1, assists: 7, creepScore: 150 },
    },
    {
      summonerName: "Enemy",
      championName: "Zed",
      team: "CHAOS",
      scores: { kills: 1, deaths: 5, assists: 0 },
    },
  ],
  gameData: { gameTime: 842.5, mapName: "Map11" },
};

test("parses the active player's stats and team", () => {
  const gs = parseLeague(sample);
  assert.equal(gs.provider, "league");
  assert.equal(gs.inGame, true);
  assert.equal(gs.hasPlayer, true);
  assert.equal(gs.champion, "Ahri");
  assert.equal(gs.team, "ORDER");
  assert.equal(gs.level, 11);
  assert.equal(gs.gold, 1234);
  assert.equal(gs.kills, 5);
  assert.equal(gs.deaths, 1);
  assert.equal(gs.assists, 7);
});

test("exposes health/maxHealth so the low-health lighting cue can fire", () => {
  const gs = parseLeague(sample);
  assert.equal(gs.health, 300);
  assert.equal(gs.maxHealth, 1500); // 20% → low health
});

test("empty / pre-game payload is safe", () => {
  const gs = parseLeague({});
  assert.equal(gs.inGame, false);
  assert.equal(gs.hasPlayer, false);
  assert.equal(gs.kills, null);
  assert.equal(gs.team, null);
});

test("missing allPlayers entry for the active player degrades gracefully", () => {
  const gs = parseLeague({
    activePlayer: { summonerName: "Ghost", championStats: { currentHealth: 1, maxHealth: 2 } },
    allPlayers: [],
    gameData: { gameTime: 10 },
  });
  assert.equal(gs.hasPlayer, true);
  assert.equal(gs.team, null);
  assert.equal(gs.kills, null);
  assert.equal(gs.health, 1);
});
