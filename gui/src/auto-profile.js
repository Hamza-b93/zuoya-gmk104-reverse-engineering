// Auto-profile switching: decide which saved profile to apply based on the
// running game. PURE — detection + mapping in, decision out. The runner
// (auto-profile-runner.js) polls detectNowPlaying() and applies the result.
//
// mapping shape: { "<steam-appid>": "<profile-file>", ..., "default": "<file>" }
//   - A game key is the Steam app id as a string (stable across launches).
//   - The optional "default" entry is applied when no mapped game is running,
//     so leaving a game round-trips back to your normal layout.
// Each decision is de-duped against `current` so a profile is applied once, not
// on every poll.

export const DEFAULT_KEY = "default";

// Decide the next profile to apply, or null to leave the keyboard alone.
//  detection: { id, name, ... } | null  (from detectNowPlaying)
//  mapping:   game-key -> profile file
//  current:   { key, file } last applied by the runner (for de-dupe)
export function pickAutoProfile(detection, mapping = {}, { current = null } = {}) {
  const key = detection && detection.id != null ? String(detection.id) : null;
  if (key && mapping[key]) {
    return decide(key, mapping[key], detection.name ?? key, current);
  }
  // No mapped game running → fall back to the default profile, if one is set.
  if (mapping[DEFAULT_KEY]) {
    return decide(DEFAULT_KEY, mapping[DEFAULT_KEY], "Default", current);
  }
  return null;
}

function decide(key, file, name, current) {
  if (current && current.key === key && current.file === file) return null; // already applied
  return { key, file, name };
}

// A game key for a detection result, or null when nothing recognizable is running.
export function gameKeyOf(detection) {
  return detection && detection.id != null ? String(detection.id) : null;
}
