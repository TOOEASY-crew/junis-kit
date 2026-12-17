// A fingerprint of the installed scripts. Every commit on main reaches plugin users under the same version
// string, so the version alone does not say which code is running; this does. SHA-256 over the scripts
// (junis.mjs and lib/*.mjs, in name order, each as "name NUL bytes"), first 12 hex characters. Computed once
// per process; 'unknown' when the files cannot be read. Never written into a generated file.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function computeBuild(scriptsDir = SCRIPTS_DIR) {
  try {
    const lib = fs.readdirSync(path.join(scriptsDir, 'lib')).filter((name) => name.endsWith('.mjs')).map((name) => `lib/${name}`);
    const names = ['junis.mjs', ...lib].sort();
    const hash = crypto.createHash('sha256');
    for (const name of names) {
      hash.update(name);
      hash.update('\0');
      hash.update(fs.readFileSync(path.join(scriptsDir, name)));
    }
    return hash.digest('hex').slice(0, 12);
  } catch {
    return 'unknown';
  }
}

let cached;

export function kitBuild() {
  if (cached === undefined) cached = computeBuild();
  return cached;
}
