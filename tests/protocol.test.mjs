// MCP 2026-07-28 upstream client (MC2, 2026-11-04): modern stateless requests first, legacy fallback once on an
// unsupported-version answer. The fake servers mirror what the hosted server and a legacy server actually answered in
// a local probe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { RemoteMcp, MODERN_PROTOCOL_VERSION, PROTOCOL_VERSION } from '../skills/junis/scripts/lib/mcp-remote.mjs';
import { clean, clientInfo, originHeaders, resetHost, setHost, withCall } from '../skills/junis/scripts/lib/origin.mjs';
import { computeBuild, kitBuild } from '../skills/junis/scripts/lib/build-id.mjs';
import { KIT_VERSION } from '../skills/junis/scripts/lib/config.mjs';

const META = 'io.modelcontextprotocol/';

function serve(handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      seen.push({ headers: req.headers, body });
      const out = handler(req.headers, body);
      res.writeHead(out.status || 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out.json));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, url: `http://127.0.0.1:${server.address().port}/mcp` })));
}

const modernServer = (headers, body) => {
  const v = headers['mcp-protocol-version'];
  if (v !== MODERN_PROTOCOL_VERSION) return { json: { jsonrpc: '2.0', id: body.id, error: { code: -32022, message: 'Unsupported protocol version' } } };
  if (headers['mcp-method'] !== body.method) return { json: { jsonrpc: '2.0', id: body.id, error: { code: -32020, message: 'mcp-method header does not match' } } };
  if (body.method === 'tools/call' && headers['mcp-name'] !== body.params.name) return { json: { jsonrpc: '2.0', id: body.id, error: { code: -32020, message: 'mcp-name header does not match' } } };
  const meta = body.params?._meta || {};
  if (!meta[`${META}clientCapabilities`] || meta[`${META}protocolVersion`] !== MODERN_PROTOCOL_VERSION) {
    return { json: { jsonrpc: '2.0', id: body.id, error: { code: -32602, message: 'missing envelope' } } };
  }
  if (body.method === 'tools/list') return { json: { jsonrpc: '2.0', id: body.id, result: { resultType: 'complete', tools: [{ name: 'add' }] } } };
  if (body.method === 'tools/call') return { json: { jsonrpc: '2.0', id: body.id, result: { resultType: 'complete', content: [{ type: 'text', text: '3' }], structuredContent: { result: 3 } } } };
  return { json: { jsonrpc: '2.0', id: body.id, result: { resultType: 'complete' } } };
};

const legacyServer = (headers, body) => {
  const v = headers['mcp-protocol-version'];
  if (v === MODERN_PROTOCOL_VERSION) {
    return { status: 400, json: { jsonrpc: '2.0', id: 'server-error', error: { code: -32600, message: `Bad Request: Unsupported protocol version: ${v}. Supported versions: 2025-06-18` } } };
  }
  if (body.method === 'tools/list') return { json: { jsonrpc: '2.0', id: body.id, result: { tools: [{ name: 'add' }] } } };
  return { json: { jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: '3' }] } } };
};

test('modern server: headers and envelope are sent, no fallback', async () => {
  const { server, seen, url } = await serve(modernServer);
  try {
    const mcp = new RemoteMcp({ url });
    assert.deepEqual((await mcp.listTools()).map((t) => t.name), ['add']);
    assert.equal((await mcp.callTool('add', { a: 1, b: 2 })).structuredContent.result, 3);
    assert.equal(mcp.protocol, 'modern');
    const call = seen.find((s) => s.body.method === 'tools/call');
    assert.equal(call.headers['mcp-name'], 'add');
    assert.equal(call.body.params._meta[`${META}clientInfo`].name, 'junis-kit');
  } finally { server.close(); }
});

test('legacy server: HTTP 400 unsupported version → falls back once and stays legacy', async () => {
  const { server, seen, url } = await serve(legacyServer);
  try {
    const mcp = new RemoteMcp({ url });
    assert.deepEqual((await mcp.listTools()).map((t) => t.name), ['add']);
    assert.equal(mcp.protocol, 'legacy');
    await mcp.callTool('add', { a: 1, b: 2 });
    const versions = seen.map((s) => s.headers['mcp-protocol-version']);
    assert.deepEqual(versions, [MODERN_PROTOCOL_VERSION, PROTOCOL_VERSION, PROTOCOL_VERSION]);
    assert.equal(seen[1].body.params._meta, undefined, 'legacy requests carry no stateless envelope');
    assert.equal(seen[1].headers['mcp-method'], undefined);
  } finally { server.close(); }
});

test('new server answering -32022 also falls back', async () => {
  const { server, url } = await serve((h, b) => (h['mcp-protocol-version'] === MODERN_PROTOCOL_VERSION
    ? { json: { jsonrpc: '2.0', id: b.id, error: { code: -32022, message: 'Unsupported protocol version' } } }
    : { json: { jsonrpc: '2.0', id: b.id, result: { tools: [] } } }));
  try {
    const mcp = new RemoteMcp({ url });
    assert.deepEqual(await mcp.listTools(), []);
    assert.equal(mcp.protocol, 'legacy');
  } finally { server.close(); }
});

test('incomplete stateless result is a clear error; auth errors do not fall back', async () => {
  const { server, url } = await serve((h, b) => (b.method === 'tools/call'
    ? { json: { jsonrpc: '2.0', id: b.id, result: { resultType: 'incomplete', inputRequests: [] } } }
    : { status: 401, json: { error: { message: 'bad key' } } }));
  try {
    const mcp = new RemoteMcp({ url });
    await assert.rejects(() => mcp.callTool('add', {}), (e) => e.code === 'mcp_incomplete');
    await assert.rejects(() => mcp.listTools(), (e) => e.code === 'unauthorized');
    assert.equal(mcp.protocol, 'modern', 'an auth failure is not a protocol mismatch');
  } finally { server.close(); }
});

// Caller identity (lib/origin.mjs) on the hosted-server client, in process.

const KIT_SELF = new RegExp(`^junis-kit/${KIT_VERSION.replace(/\./g, "\\.")}\\+[0-9a-f]{12}$`);

function withOriginEnv(value, fn) {
  const before = process.env.JUNIS_KIT_CLIENT_ORIGIN;
  if (value === undefined) delete process.env.JUNIS_KIT_CLIENT_ORIGIN;
  else process.env.JUNIS_KIT_CLIENT_ORIGIN = value;
  return Promise.resolve(fn()).finally(() => {
    if (before === undefined) delete process.env.JUNIS_KIT_CLIENT_ORIGIN;
    else process.env.JUNIS_KIT_CLIENT_ORIGIN = before;
  });
}

test('without a host the kit names itself, with its build fingerprint, and no via hop', () => withOriginEnv(undefined, async () => {
  resetHost();
  const { server, seen, url } = await serve(modernServer);
  try {
    await new RemoteMcp({ url }).callTool('add', {});
    const { headers, body } = seen.at(-1);
    assert.equal(headers['x-junis-client-name'], 'junis-kit');
    assert.match(`junis-kit/${headers['x-junis-client-version']}`, KIT_SELF);
    assert.match(headers['user-agent'], KIT_SELF);
    assert.equal(headers['x-junis-via'], undefined);
    assert.equal(headers['x-junis-tool'], undefined, 'outside a tool call there is no tool name');
    assert.equal(body.params._meta[`${META}clientInfo`].name, 'junis-kit');
    assert.match(`junis-kit/${body.params._meta[`${META}clientInfo`].version}`, KIT_SELF);
  } finally { server.close(); }
}));

test('with a host, the host is named and the kit is the via hop', () => withOriginEnv(undefined, async () => {
  setHost({ name: 'claude-code', version: '2.1.0' });
  const { server, seen, url } = await serve(modernServer);
  try {
    await new RemoteMcp({ url }).callTool('add', {});
    const { headers, body } = seen.at(-1);
    assert.equal(headers['x-junis-client-name'], 'claude-code');
    assert.equal(headers['x-junis-client-version'], '2.1.0');
    assert.match(headers['x-junis-via'], KIT_SELF);
    assert.deepEqual(body.params._meta[`${META}clientInfo`], { name: 'claude-code', version: '2.1.0' });
    assert.deepEqual(clientInfo(), { name: 'claude-code', version: '2.1.0' });
  } finally {
    server.close();
    resetHost();
  }
}));

test('two tool calls at once keep their own tool name and request id', () => withOriginEnv(undefined, async () => {
  resetHost();
  const { server, seen, url } = await serve(modernServer);
  try {
    const twice = (tool) => withCall(tool, async () => {
      const mcp = new RemoteMcp({ url });
      await mcp.callTool('add', {});
      await new Promise((resolve) => setTimeout(resolve, 5));
      await mcp.callTool('add', {});
    });
    await Promise.all([twice('first_tool'), twice('second_tool')]);
    const byTool = (tool) => seen.filter((s) => s.headers['x-junis-tool'] === tool).map((s) => s.headers['x-request-id']);
    const first = byTool('first_tool');
    const second = byTool('second_tool');
    assert.equal(first.length, 2);
    assert.equal(second.length, 2);
    assert.equal(new Set(first).size, 1, 'one id for every request of one call');
    assert.equal(new Set(second).size, 1);
    assert.notEqual(first[0], second[0]);
  } finally { server.close(); }
}));

test('host values are cleaned: no line breaks, allowed characters only, length capped', () => {
  assert.equal(clean('claude\r\nX-Evil: 1'), 'claudeX-Evil: 1');
  assert.equal(clean('a'.repeat(100)).length, 64);
  assert.equal(clean('명령'), '');
  // The hosted server's rule (junis-magic origin.clean): spaces collapse, a value that is not a string is nothing.
  assert.equal(clean('  claude   code  '), 'claude code');
  assert.equal(clean(42), '');
  assert.equal(clean({ name: 'x' }), '');
  setHost({ name: '\n\n', version: '1' });
  assert.equal(originHeaders()['X-Junis-Client-Name'], 'junis-kit', 'a name that cleans to nothing is no host');
  setHost({ name: 'cursor\nX', version: 'v1\r\n' });
  assert.equal(originHeaders()['X-Junis-Client-Name'], 'cursorX');
  assert.equal(originHeaders()['X-Junis-Client-Version'], 'v1');
  resetHost();
});

test('JUNIS_KIT_CLIENT_ORIGIN=0: the request headers and clientInfo have the 0.1.0 shape, exactly', () => withOriginEnv('0', async () => {
  setHost({ name: 'claude-code', version: '2.1.0' });
  const { server, seen, url } = await serve(modernServer);
  try {
    await withCall('some_tool', () => new RemoteMcp({ url }).callTool('add', {}));
    const { headers, body } = seen.at(-1);
    const sent = Object.keys(headers).filter((name) => !['host', 'connection', 'content-length', 'accept-encoding', 'accept-language', 'sec-fetch-mode'].includes(name)).sort();
    assert.deepEqual(sent, ['accept', 'content-type', 'mcp-method', 'mcp-name', 'mcp-protocol-version', 'user-agent']);
    assert.equal(headers['user-agent'], `junis-kit/${KIT_VERSION}`);
    assert.deepEqual(body.params._meta[`${META}clientInfo`], { name: 'junis-kit', version: KIT_VERSION });
  } finally {
    server.close();
    resetHost();
  }
}));

test('the build fingerprint is 12 hex characters, stable, and changes when a script changes', () => {
  const scripts = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'skills', 'junis', 'scripts');
  assert.match(kitBuild(), /^[0-9a-f]{12}$/);
  assert.equal(computeBuild(scripts), kitBuild());
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'junis-build-'));
  try {
    fs.cpSync(scripts, copy, { recursive: true });
    assert.equal(computeBuild(copy), kitBuild(), 'a copy has the same fingerprint');
    fs.appendFileSync(path.join(copy, 'lib', 'args.mjs'), '\n');
    assert.notEqual(computeBuild(copy), kitBuild());
    assert.equal(computeBuild(path.join(copy, 'missing')), 'unknown');
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
});
