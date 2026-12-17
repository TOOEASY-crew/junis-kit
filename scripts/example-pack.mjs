#!/usr/bin/env node
// Turn an example folder into a junis.pack/v1 request body (the server's install path: plan → apply → rollback).
// The format is defined in the Junis repo, app/docs/JUNIS_PACK_FORMAT.md — this script only picks the files that format knows,
// writes junis-pack.json with their SHA-256, and prints {"pack": {"files": {...}}} for POST /api/external/management/packs/plan.
//
//   node scripts/example-pack.mjs examples/daily-brief > pack-body.json
//   node scripts/example-pack.mjs examples/long-running-builder --extra-parts > pack-body.json
//   junis api POST /management/packs/plan @pack-body.json      (then apply with the confirm_token, same body)
//
// Kept out of the pack: PROMPT.md, RUNSHEET.md, VERIFIED.md, scripts and pages. board.json, glossary.json, knowledge/ and evals/
// go in only with --extra-parts: a server installs them only when it runs with PACK_EXTRA_PARTS_ENABLED=1 (otherwise the plan lists
// them as not installed). A board goal that still holds a <PLACEHOLDER> is noted — edit it before you install.
// schedule.json becomes schedules.json only when every schedule uses keys the format carries (contract, target_agent);
// a schedule with other metadata (target_agent_id, precondition) is left out with a note — create it with the run sheet.
// Nothing is sent: printing the body is all this script does.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCHEDULE_METADATA = new Set(['contract', 'target_agent']);
const EXTRA_DIRS = ['knowledge', 'evals'];
const PLACEHOLDER = /<[A-Z][A-Z0-9_]*>/;

const sha = (text) => crypto.createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

function walk(dir, base = dir, out = []) {
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, base, out);
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

export function examplePack(folder, { extraParts = false } = {}) {
  const name = path.basename(path.resolve(folder));
  const read = (rel) => fs.readFileSync(path.join(folder, rel), 'utf8');
  const has = (rel) => fs.existsSync(path.join(folder, rel));
  const files = {};
  const notes = [];
  for (const rel of ['squad.json', 'skills.json', 'README.md']) if (has(rel)) files[rel] = read(rel);
  if (has('skills')) for (const rel of walk(path.join(folder, 'skills'))) files[`skills/${rel}`] = read(`skills/${rel}`);
  if (has('schedule.json')) {
    const schedules = JSON.parse(read('schedule.json'));
    const odd = schedules.filter((s) => Object.keys(s.metadata || {}).some((k) => !SCHEDULE_METADATA.has(k)));
    if (odd.length) notes.push(`schedule.json left out: ${odd.map((s) => s.name).join(', ')} uses metadata the pack format does not carry (create it with RUNSHEET.md)`);
    else files['schedules.json'] = JSON.stringify(schedules, null, 2) + '\n';
  }
  if (extraParts) {
    for (const rel of ['board.json', 'glossary.json']) if (has(rel)) files[rel] = read(rel);
    for (const dir of EXTRA_DIRS) if (has(dir)) for (const rel of walk(path.join(folder, dir))) files[`${dir}/${rel}`] = read(`${dir}/${rel}`);
    if (files['board.json'] && PLACEHOLDER.test(files['board.json'])) notes.push('board.json still holds a placeholder (like <YOUR_BUILD_GOAL>) — edit it before you install');
  }
  if (!Object.keys(files).some((rel) => rel !== 'README.md')) throw new Error(`${folder}: nothing installable (no squad.json, skills or schedules)`);
  const manifest = {
    apiVersion: 'junis.pack/v1', name, version: '1.0.0', publisher: 'junis-kit example',
    description: `The ${name} example from junis-kit`,
    files: Object.fromEntries(Object.keys(files).sort().map((rel) => [rel, sha(files[rel])])),
  };
  return { body: { pack: { files: { 'junis-pack.json': JSON.stringify(manifest, null, 2) + '\n', ...files } } }, notes };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const extraParts = args.includes('--extra-parts');
  const folder = args.find((a) => !a.startsWith('--'));
  if (!folder) {
    console.error('usage: node scripts/example-pack.mjs <examples/name> [--extra-parts]');
    process.exit(2);
  }
  const { body, notes } = examplePack(folder, { extraParts });
  for (const note of notes) console.error(`note: ${note}`);
  process.stdout.write(JSON.stringify(body) + '\n');
}
