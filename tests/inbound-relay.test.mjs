// examples/inbound-bridge/relay.mjs — a 409 idempotency_request_outstanding (another request with the same key is
// still passing the platform's gate) is not "Not started": the relay waits Retry-After and sends once more with the
// same key (review WP-DX-3b, 2026-12-15). Other refusals end as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RELAY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'examples', 'inbound-bridge', 'relay.mjs');

async function serve(answers) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      seen.push({ key: req.headers['idempotency-key'], at: Date.now(), body });
      const a = answers[Math.min(seen.length - 1, answers.length - 1)];
      res.writeHead(a.status, { 'Content-Type': 'application/json', ...(a.headers || {}) });
      res.end(JSON.stringify(a.body));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { seen, server, base: `http://127.0.0.1:${server.address().port}` };
}

function run(base, event) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [RELAY], { env: { ...process.env, JUNIS_API_KEY: 'test-key', JUNIS_API_BASE: base } });
    let out = '';
    let err = '';
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(JSON.stringify(event));
  });
}

const outstanding = (where) => ({
  status: 409,
  headers: { 'Retry-After': '1' },
  body: where === 'detail'
    ? { detail: { error: { code: 'idempotency_request_outstanding', message: 'busy' } } }
    : { error: { code: 'idempotency_request_outstanding', message: 'busy' } },
});
const started = { status: 202, body: { session_id: 's-1', started_at: '2026-12-15T00:00:00Z' } };

test('409 outstanding: waits Retry-After, sends once more with the same key, and reports the run', async () => {
  for (const where of ['error', 'detail']) {
    const { seen, server, base } = await serve([outstanding(where), started]);
    try {
      const r = await run(base, { id: 'evt-1', source: 'crm', text: 'hello' });
      assert.equal(r.code, 0, r.err);
      assert.equal(seen.length, 2);
      assert.equal(seen[0].key, 'evt-1');
      assert.equal(seen[1].key, 'evt-1');
      assert.equal(seen[1].body, seen[0].body, 'the same body, so the key is not a 422');
      assert.ok(seen[1].at - seen[0].at >= 900, `waited ${seen[1].at - seen[0].at} ms`);
      assert.equal(JSON.parse(r.out.trim()).session_id, 's-1');
    } finally {
      server.close();
    }
  }
});

test('409 outstanding twice: one retry only, then "Not started"', async () => {
  const { seen, server, base } = await serve([outstanding('error')]);
  try {
    const r = await run(base, { id: 'evt-2', text: 'hello' });
    assert.equal(r.code, 1);
    assert.equal(seen.length, 2);
    assert.match(r.err, /Not started \(409\)/);
  } finally {
    server.close();
  }
});

test('other refusals (a 409 with another code, 402) are not retried', async () => {
  for (const answer of [
    { status: 409, headers: { 'Retry-After': '1' }, body: { error: { code: 'idempotency_run_completed' } } },
    { status: 402, body: { error: { code: 'insufficient_credits' } } },
  ]) {
    const { seen, server, base } = await serve([answer, started]);
    try {
      const r = await run(base, { id: 'evt-3', text: 'hello' });
      assert.equal(r.code, 1);
      assert.equal(seen.length, 1);
    } finally {
      server.close();
    }
  }
});
