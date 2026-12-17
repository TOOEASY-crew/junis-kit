#!/usr/bin/env node
// Rewrites the recorded hosted catalogue (tests/fixtures/tools-list.prod.json) from the hosted MCP server's
// tools/list snapshot, and records where it came from in tests/fixtures/tools-list.source.json.
//
//   node scripts/sync-tools-fixture.mjs <path to the hosted MCP server's tools/list snapshot>
//   node scripts/sync-tools-fixture.mjs --check <path>   exit 1 when the fixture differs from what <path> gives
//
// The snapshot is a JSON file whose `tools` array is the server's tools/list answer as sent on the wire. The
// fixture is written in one fixed form (one line, no trailing newline, tools and keys in the snapshot's order) so
// --check gives the same answer on every run. The fixture is never edited by hand: tests/skill.test.mjs compares
// its SHA-256 with the source file and fails on a hand edit. No network, no dependency; the path is an argument.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FIXTURE = path.join(REPO, 'tests', 'fixtures', 'tools-list.prod.json');
export const SOURCE = path.join(REPO, 'tests', 'fixtures', 'tools-list.source.json');

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

// What the fixture and the source record must be for this snapshot. Pure: reads nothing but the bytes given.
export function buildFromSnapshot(snapshotBytes) {
  let snapshot;
  try {
    snapshot = JSON.parse(Buffer.from(snapshotBytes).toString('utf8'));
  } catch (err) {
    throw new Error(`The snapshot is not JSON: ${err.message}`);
  }
  const tools = snapshot?.tools;
  if (!Array.isArray(tools) || !tools.length || !tools.every((tool) => tool && typeof tool.name === 'string')) {
    throw new Error('The snapshot has no "tools" array of named tools');
  }
  const fixture = JSON.stringify({ jsonrpc: '2.0', id: 2, result: { tools } });
  const source = `${JSON.stringify({
    source_sha256: sha256(snapshotBytes),
    fixture_sha256: sha256(Buffer.from(fixture, 'utf8')),
    tool_count: tools.length,
  }, null, 2)}\n`;
  return { fixture, source, toolCount: tools.length };
}

function readOrEmpty(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return '';
    throw err;
  }
}

export function main(argv = process.argv.slice(2)) {
  const check = argv[0] === '--check';
  const target = check ? argv[1] : argv[0];
  if (!target || argv.length > (check ? 2 : 1)) {
    process.stderr.write('Usage: node scripts/sync-tools-fixture.mjs [--check] <path to the hosted MCP server tools/list snapshot>\n');
    return 2;
  }
  const built = buildFromSnapshot(fs.readFileSync(target));
  if (check) {
    const same = readOrEmpty(FIXTURE) === built.fixture && readOrEmpty(SOURCE) === built.source;
    process.stderr.write(same
      ? `The fixture matches the snapshot (${built.toolCount} tools).\n`
      : 'The fixture differs from the snapshot. Run `npm run fixture -- <path>` and update the numbers the documents state.\n');
    return same ? 0 : 1;
  }
  fs.writeFileSync(FIXTURE, built.fixture);
  fs.writeFileSync(SOURCE, built.source);
  process.stdout.write(`${JSON.stringify({
    tools: built.toolCount,
    fixture: path.relative(REPO, FIXTURE),
    then: 'Run `npm run check`; the documents that state the catalogue size must say the new numbers. Measure the hosted guide length again (guideK in tests/skill.test.mjs).',
  })}\n`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exitCode = 1;
  }
}
