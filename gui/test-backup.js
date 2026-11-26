// Tests for backup bundles: round-trip and rejection of bad input before anything
// is written to the profile library.
// Run: node --test test-backup.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildBackup, parseBackup, BACKUP_SCHEMA } from "./src/backup.js";

const profile = (name = "gaming") => ({
  schema: "keeb-control/profile",
  version: 1,
  name,
  device: { rows: 1, cols: 2, layerCount: 2 },
  keymap: [4, 5, 6, 7],
  lighting: null,
});

test("parseBackup returns the profiles from a bundle it built", () => {
  const bundle = JSON.parse(JSON.stringify(buildBackup({ profiles: [profile()] })));
  const out = parseBackup(bundle);
  assert.equal(out.length, 1);
  assert.equal(out[0].name, "gaming");
});

test("parseBackup rejects a file that is not a backup", () => {
  assert.throws(() => parseBackup({ schema: "keeb-control/profile", profiles: [] }), /Not a Keeb/);
  assert.throws(() => parseBackup(null), /Not a Keeb/);
});

test("parseBackup rejects an unsupported backup version", () => {
  assert.throws(
    () => parseBackup({ schema: BACKUP_SCHEMA, version: 99, profiles: [] }),
    /Unsupported backup version/
  );
});

test("parseBackup rejects a corrupt profile so nothing partial is restored", () => {
  const bad = { ...profile("broken"), keymap: [4, 5, 6] }; // 3 codes, expected 4
  const bundle = buildBackup({ profiles: [profile(), bad] });
  assert.throws(() => parseBackup(bundle), /Profile keymap has 3 codes/);
});
