// Lighting scheduler: apply a saved lighting patch at set times of day. PURE —
// the slot list + current time in, the active slot out. The runner
// (light-schedule-runner.js) polls the clock and applies the active slot's patch
// via setLighting.
//
// A schedule is a list of { time: "HH:MM", patch: {effect,brightness,speed,hue,
// sat} }. The active slot is the latest one whose time has passed today; before
// the first slot it wraps to the last slot of the day (so an evening slot still
// holds through the small hours until the morning slot).

// "HH:MM" -> minutes since midnight, or null if malformed.
export function toMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

// The slot active at `now` (a Date, or minutes-since-midnight), or null if the
// schedule has no valid slots. The returned slot carries its original index `i`.
export function activeSlot(slots, now = new Date()) {
  if (!Array.isArray(slots) || slots.length === 0) return null;
  const cur = now instanceof Date ? now.getHours() * 60 + now.getMinutes() : Number(now);
  const valid = slots
    .map((s, i) => ({ ...s, i, mins: toMinutes(s.time) }))
    .filter((s) => s.mins != null)
    .sort((a, b) => a.mins - b.mins);
  if (valid.length === 0) return null;
  let active = valid[valid.length - 1]; // overnight wrap: last slot of the day
  for (const s of valid) {
    if (s.mins <= cur) active = s;
  }
  return active;
}

// True if the slot list is non-empty and every entry has a valid time + patch.
export function isValidSchedule(slots) {
  return (
    Array.isArray(slots) &&
    slots.length > 0 &&
    slots.every((s) => toMinutes(s.time) != null && s.patch && typeof s.patch === "object")
  );
}
