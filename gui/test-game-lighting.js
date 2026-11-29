// Offline unit tests for the game-reactive lighting mapper. No device/network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { gameLightingPatch, GAME_LIGHTING_RULES, _internal } from "./src/game-lighting.js";

const base = { inGame: true, hasPlayer: true, team: "CT", health: 100, bomb: null };

test("not in game → idle, no patch (leaves user lighting alone)", () => {
  assert.deepEqual(gameLightingPatch({ inGame: false }), { patch: null, rule: "idle" });
  assert.deepEqual(gameLightingPatch(null), { patch: null, rule: "idle" });
  assert.equal(gameLightingPatch({ inGame: true, hasPlayer: false }).rule, "idle");
});

test("bomb planted beats everything else", () => {
  const gs = { ...base, bomb: "planted", health: 5, team: "T" };
  const { patch, rule } = gameLightingPatch(gs);
  assert.equal(rule, "bomb");
  assert.deepEqual(patch, _internal.SCENE.bomb);
});

test("bomb states other than planted do not fire", () => {
  for (const b of ["exploded", "defused", null]) {
    assert.notEqual(gameLightingPatch({ ...base, bomb: b }).rule, "bomb");
  }
});

test("low health pulses red at/under threshold", () => {
  assert.equal(gameLightingPatch({ ...base, health: 20 }).rule, "lowHealth");
  assert.equal(gameLightingPatch({ ...base, health: 21 }).rule, "team");
  assert.equal(gameLightingPatch({ ...base, health: 5 }).patch.hue, 0);
});

test("configurable low-health threshold", () => {
  assert.equal(gameLightingPatch({ ...base, health: 40 }, { lowHealthAt: 50 }).rule, "lowHealth");
});

test("team color: CT blue vs T orange", () => {
  assert.deepEqual(gameLightingPatch({ ...base, team: "CT" }).patch, _internal.SCENE.teamCT);
  assert.deepEqual(gameLightingPatch({ ...base, team: "T" }).patch, _internal.SCENE.teamT);
});

test("in-game with no team → neutral", () => {
  assert.equal(gameLightingPatch({ inGame: true, hasPlayer: true, team: null }).rule, "neutral");
});

test("health/maxHealth is normalized to a percentage", () => {
  // 150/750 = 20% → low health.
  assert.equal(_internal.healthPct({ health: 150, maxHealth: 750 }), 20);
  assert.equal(
    gameLightingPatch({ inGame: true, hasPlayer: true, health: 150, maxHealth: 750 }).rule,
    "lowHealth"
  );
});

test("rules can be masked by id", () => {
  const gs = { ...base, bomb: "planted" };
  // Disable the bomb rule → falls through to team.
  assert.equal(gameLightingPatch(gs, { enabled: ["lowHealth", "team", "neutral"] }).rule, "team");
});

test("rule catalog ids are unique and ordered by priority", () => {
  const ids = GAME_LIGHTING_RULES.map((r) => r.id);
  assert.deepEqual(ids, ["bomb", "flashed", "lowHealth", "roundEnd", "team", "neutral"]);
  assert.equal(new Set(ids).size, ids.length);
});

test("flashbang whites out, above low-health priority", () => {
  const { patch, rule } = gameLightingPatch({ ...base, flashed: 200, health: 5 });
  assert.equal(rule, "flashed");
  assert.equal(patch.sat, 0); // white
  // Below the blind threshold it does not fire.
  assert.notEqual(gameLightingPatch({ ...base, flashed: 50 }).rule, "flashed");
});

test("round end: win is green, loss is dim red", () => {
  assert.deepEqual(gameLightingPatch({ ...base, roundWon: true }).patch, _internal.SCENE.roundWin);
  assert.deepEqual(
    gameLightingPatch({ ...base, roundWon: false }).patch,
    _internal.SCENE.roundLoss
  );
  // Mid-round (null) falls through to team.
  assert.equal(gameLightingPatch({ ...base, roundWon: null }).rule, "team");
});

test("patches are fresh copies (no shared mutable scene state)", () => {
  const a = gameLightingPatch({ ...base, team: "CT" }).patch;
  a.hue = 999;
  const b = gameLightingPatch({ ...base, team: "CT" }).patch;
  assert.equal(b.hue, _internal.SCENE.teamCT.hue);
});
