// Game-reactive lighting: map a normalized GSI GameState (see src/providers/*)
// to a lighting patch for setLighting() (src/lighting.js). PURE — state in,
// patch out, no device or network I/O. The runner applies the latest patch
// (latest-wins, like the screen stream), so no transient/flash bookkeeping is
// needed here: a "pulse" is just the Breathing effect; a steady cue is Solid.
//
// Effect indices are the firmware's own VIA JSON menu: LIGHT_MODE = 6 (steady
// pattern) and BREATHE_MODE = 5 (gradient pulse). NOT conventional QMK 1/2.
// Stock firmware has no static single-colour effect, so "solid" scenes are
// steady (effect 6) but the firmware may not render their hue.
// `gameLightingPatch` never invents fields the GameState didn't carry, so a
// provider that omits (say) health simply won't trigger the low-health rule.

const EFFECT = { solid: 6, breathing: 5 };

// Byte hues (0-255) for the cues. 0 = red, ~25 ≈ orange, ~85 ≈ green, ~150 ≈ blue.
const HUE = { red: 0, orange: 25, green: 85, blue: 150, teal: 120 };

// Named target scenes. Each is a full patch so the applied state is deterministic
// regardless of what was showing before.
const SCENE = {
  bomb: { effect: EFFECT.breathing, brightness: 255, speed: 255, hue: HUE.red, sat: 255 },
  flashed: { effect: EFFECT.solid, brightness: 255, speed: 0, hue: 0, sat: 0 }, // white-out
  lowHealth: { effect: EFFECT.breathing, brightness: 255, speed: 225, hue: HUE.red, sat: 255 },
  roundWin: { effect: EFFECT.solid, brightness: 220, speed: 0, hue: HUE.green, sat: 255 },
  roundLoss: { effect: EFFECT.solid, brightness: 120, speed: 0, hue: HUE.red, sat: 255 },
  teamCT: { effect: EFFECT.solid, brightness: 185, speed: 0, hue: HUE.blue, sat: 255 },
  teamT: { effect: EFFECT.solid, brightness: 185, speed: 0, hue: HUE.orange, sat: 255 },
  neutral: { effect: EFFECT.solid, brightness: 160, speed: 0, hue: HUE.teal, sat: 180 },
};

// Rule catalog — also drives the UI so the list and the logic stay in sync.
// Ordered by priority (first match wins). `when` reads the GameState; `scene`
// names the SCENE to apply.
export const GAME_LIGHTING_RULES = [
  {
    id: "bomb",
    label: "Bomb planted → fast red pulse",
    scene: "bomb",
    when: (gs) => gs.bomb === "planted",
  },
  {
    id: "flashed",
    label: "Flashbanged → white-out",
    scene: "flashed",
    when: (gs) => typeof gs.flashed === "number" && gs.flashed >= 100,
  },
  {
    id: "lowHealth",
    label: "Low health → red pulse",
    scene: "lowHealth",
    when: (gs, o) => healthPct(gs) != null && healthPct(gs) <= o.lowHealthAt,
  },
  {
    id: "roundEnd",
    label: "Round win → green / loss → dim red",
    scene: null, // resolved from gs.roundWon below
    when: (gs) => gs.roundWon === true || gs.roundWon === false,
  },
  {
    id: "team",
    label: "Team color (CT blue / T orange)",
    scene: null, // resolved from gs.team below
    when: (gs) => gs.team === "CT" || gs.team === "T",
  },
  {
    id: "neutral",
    label: "In-game default (calm teal)",
    scene: "neutral",
    when: (gs) => gs.inGame === true,
  },
];

// Health as a 0-100 percentage across providers:
//  - CS2 reports `health` already 0-100.
//  - A provider that carries health + maxHealth (e.g. a future Dota HP field)
//    is normalized here. Anything else yields null (rule won't fire).
function healthPct(gs) {
  if (typeof gs.maxHealth === "number" && gs.maxHealth > 0 && typeof gs.health === "number") {
    return Math.max(0, Math.min(100, (gs.health / gs.maxHealth) * 100));
  }
  if (typeof gs.health === "number") return Math.max(0, Math.min(100, gs.health));
  return null;
}

// Map a GameState to { patch, rule }:
//  - Not in a live game (or no player) → { patch: null, rule: "idle" }: the
//    caller leaves lighting untouched rather than fighting the user's own config.
//  - Otherwise the first matching rule's scene, with team resolved per side.
// opts.lowHealthAt is the health% threshold (default 20). opts.enabled lets the
// caller mask individual rule ids.
export function gameLightingPatch(gs, opts = {}) {
  const o = { lowHealthAt: 20, enabled: null, ...opts };
  if (!gs || gs.inGame !== true || gs.hasPlayer === false) {
    return { patch: null, rule: "idle" };
  }
  for (const rule of GAME_LIGHTING_RULES) {
    if (o.enabled && !o.enabled.includes(rule.id)) continue;
    if (!rule.when(gs, o)) continue;
    let sceneName = rule.scene;
    if (rule.id === "team") sceneName = gs.team === "CT" ? "teamCT" : "teamT";
    else if (rule.id === "roundEnd") sceneName = gs.roundWon ? "roundWin" : "roundLoss";
    return { patch: { ...SCENE[sceneName] }, rule: rule.id };
  }
  return { patch: null, rule: "idle" };
}

export const _internal = { SCENE, healthPct };
