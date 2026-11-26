// Backup bundles: every saved profile plus a snapshot of the live device in one
// JSON file. Restoring a bundle only adds profiles to the library. It never
// writes to the keyboard, so a restore can't change the board by itself.
import { PROFILE_VERSION, validateProfile } from "./profiles.js";

export const BACKUP_SCHEMA = "keeb-control/backup";
export const BACKUP_VERSION = 1;

export function buildBackup({ profiles, created = new Date().toISOString() }) {
  return {
    schema: BACKUP_SCHEMA,
    version: BACKUP_VERSION,
    created,
    profiles,
  };
}

// Parse and check a backup bundle. Each profile must be a valid profile
// (version and schema) so a corrupt entry is rejected before anything is written.
export function parseBackup(bundle) {
  if (!bundle || bundle.schema !== BACKUP_SCHEMA) {
    throw new Error("Not a Keeb Control backup file.");
  }
  if (bundle.version !== BACKUP_VERSION) {
    throw new Error(`Unsupported backup version ${bundle.version} (expected ${BACKUP_VERSION}).`);
  }
  if (!Array.isArray(bundle.profiles)) throw new Error("Backup has no profile list.");
  for (const p of bundle.profiles) {
    if (p?.schema !== "keeb-control/profile" || p.version !== PROFILE_VERSION) {
      throw new Error("Backup contains a profile in an unsupported format.");
    }
    // Geometry is checked against the profile's own device block, so this only
    // catches a malformed keymap array.
    validateProfile(p, { rows: p.device?.rows, cols: p.device?.cols });
  }
  return bundle.profiles;
}
