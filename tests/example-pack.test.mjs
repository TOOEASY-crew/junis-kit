// Every example with a squad converts to a pack body whose manifest lists each file with its SHA-256 (format: Junis app/docs/JUNIS_PACK_FORMAT.md).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { examplePack } from '../scripts/example-pack.mjs';

const EXAMPLES = ['daily-brief', 'data-analyst', 'generate-and-review', 'inbound-bridge', 'knowledge-wiki', 'long-running-builder', 'support-desk'];
const ALLOWED = /^(squad\.json|skills\.json|schedules\.json|README\.md|skills\/.+)$/;

for (const name of EXAMPLES) {
  test(`${name} becomes a pack body`, () => {
    const { body } = examplePack(`examples/${name}`);
    const files = body.pack.files;
    const manifest = JSON.parse(files['junis-pack.json']);
    assert.equal(manifest.apiVersion, 'junis.pack/v1');
    assert.equal(manifest.name, name);
    for (const [rel, text] of Object.entries(files)) {
      if (rel === 'junis-pack.json') continue;
      assert.match(rel, ALLOWED);
      assert.equal(manifest.files[rel], crypto.createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex'));
    }
    assert.ok(files['squad.json'] && files['skills.json']);
  });
}

test('a schedule with metadata the format does not carry is left out with a note', () => {
  const { body, notes } = examplePack('examples/long-running-builder');
  assert.equal(body.pack.files['schedules.json'], undefined);
  assert.equal(notes.length, 1);
  assert.ok(examplePack('examples/daily-brief').body.pack.files['schedules.json']);
});

test('--extra-parts carries board.json and notes a placeholder goal; the default output does not change', () => {
  const plain = examplePack('examples/long-running-builder');
  const extra = examplePack('examples/long-running-builder', { extraParts: true });
  assert.equal(plain.body.pack.files['board.json'], undefined);
  const files = extra.body.pack.files;
  const manifest = JSON.parse(files['junis-pack.json']);
  assert.equal(JSON.parse(files['board.json']).board, 'build');
  assert.equal(manifest.files['board.json'], crypto.createHash('sha256').update(Buffer.from(files['board.json'], 'utf8')).digest('hex'));
  assert.ok(extra.notes.some((n) => n.includes('placeholder')));
  // examples without extra parts give the same body either way
  assert.deepEqual(examplePack('examples/daily-brief', { extraParts: true }).body, examplePack('examples/daily-brief').body);
});
