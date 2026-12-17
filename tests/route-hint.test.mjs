// Optional X-Junis-Route helper (2026-12-13, RUN-A-10): same vectors as the server's
// common/external_route_hint.expected_hint (a Korean id and ':' inside a value included), off by default.
import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { ExternalApi } from '../skills/junis/scripts/lib/api.mjs';
import { ROUTE_HINT_ENV, ROUTE_HINT_HEADER, routeHint, routeHintHeaders } from '../skills/junis/scripts/lib/route-hint.mjs';

const ORG = '22222222-2222-2222-2222-222222222222';
const ON = { [ROUTE_HINT_ENV]: '1' };

test('route hint matches the server vectors', () => {
  assert.equal(routeHint('4eea0e97-0000-4000-8000-000000000001', 'user-42'), 'u-1085e0bf196d3691');
  assert.equal(routeHint('조직-가', '사용자:김'), 'u-d268e220397dea90');
  assert.equal(routeHint('org:a', 'b'), 'u-82ebd669d9639410');
});

test('off by default and only on delegated calls the server reads it on', () => {
  const body = { on_behalf_of: 'u1' };
  assert.deepEqual(routeHintHeaders('POST', '/v1/chat/completions', ORG, { body }, {}), {});
  const want = { [ROUTE_HINT_HEADER]: routeHint(ORG, 'u1') };
  assert.deepEqual(routeHintHeaders('POST', '/v1/chat/completions', ORG, { body }, ON), want);
  assert.deepEqual(routeHintHeaders('POST', '/v1/chat/completions', ORG, { body: JSON.stringify(body) }, ON), want);
  assert.deepEqual(routeHintHeaders('POST', '/agents/a1/completions', ORG, { body }, ON), want);
  assert.deepEqual(routeHintHeaders('POST', '/v1/warmup', ORG, { body }, ON), want);
  assert.deepEqual(routeHintHeaders('GET', '/sessions/s1/messages', ORG, { query: { on_behalf_of: 'u1' } }, ON), want);
  assert.deepEqual(routeHintHeaders('DELETE', '/sessions/s1', ORG, { query: { on_behalf_of: 'u1' } }, ON), {});
  assert.deepEqual(routeHintHeaders('POST', '/v1/chat/completions', ORG, { body: { messages: [] } }, ON), {});
  assert.deepEqual(routeHintHeaders('POST', '/v1/chat/completions', '', { body }, ON), {});
  assert.deepEqual(routeHintHeaders('GET', '/management/users', ORG, { query: { on_behalf_of: 'u1' } }, ON), {});
});

test('the client sends the header only when switched on', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.headers[ROUTE_HINT_HEADER.toLowerCase()] ?? null);
    res.setHeader('Content-Type', 'application/json');
    res.end('{"ok":true}');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const api = new ExternalApi({ apiBase: `http://127.0.0.1:${port}/api/external`, apiKey: 'jk_test_fake_route_hint_key_0000', organizationId: ORG });
  const before = process.env[ROUTE_HINT_ENV];
  try {
    delete process.env[ROUTE_HINT_ENV];
    await api.request('POST', '/v1/chat/completions', { body: { on_behalf_of: 'u1' } });
    process.env[ROUTE_HINT_ENV] = '1';
    await api.request('POST', '/api/external/v1/chat/completions', { body: { on_behalf_of: 'u1' } });
  } finally {
    if (before === undefined) delete process.env[ROUTE_HINT_ENV]; else process.env[ROUTE_HINT_ENV] = before;
    server.close();
  }
  assert.deepEqual(seen, [null, routeHint(ORG, 'u1')]);
});
