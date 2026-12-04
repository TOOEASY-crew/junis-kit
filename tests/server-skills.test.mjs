// The bridge passes the hosted server's skills (SEP-2640, `skills/list` / `skills/get`) and resources
// through to its client, but only when the server offers them. With them off — the default on the
// server — every answer the client gets must be the bytes it got before the pass-through existed.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { REPO, runCli, startBridge as launchBridge } from './helpers/harness.mjs';
import { MOCK_GUIDE, MOCK_SKILL_FILES, USER_KEY, startMockJunis } from './helpers/mock-junis.mjs';
import { MAX_RESULT_CHARS } from '../skills/junis/scripts/lib/bridge.mjs';

const MODERN = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
const INIT = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } };
const SKILLS = 'io.modelcontextprotocol/skills';
const PASSED = ['resources/list', 'resources/read', 'resources/templates/list', 'skills/list', 'skills/get', 'resources/directory/read'];
const catalogue = JSON.parse(fs.readFileSync(path.join(REPO, 'tests', 'fixtures', 'tools-list.prod.json'), 'utf8')).result.tools;

const open = [];
after(async () => {
  for (const item of open.reverse()) await item.close().catch(() => {});
});
async function mockWith(options) {
  const mock = await startMockJunis(options);
  open.push(mock);
  return mock;
}
// The relay is opt-in (JUNIS_KIT_SERVER_SKILLS=1). bridgeFor turns it on unless a test sets the variable;
// plainBridge is a default installation, the variable unset.
function plainBridge(options = {}) {
  const bridge = launchBridge(options);
  open.push(bridge);
  return bridge;
}
function bridgeFor(options = {}) {
  const env = options.env || {};
  return plainBridge({ ...options, env: 'JUNIS_KIT_SERVER_SKILLS' in env ? env : { ...env, JUNIS_KIT_SERVER_SKILLS: '1' } });
}
async function loggedInHome(mock) {
  const { tempDir } = await import('./helpers/harness.mjs');
  const kitHome = tempDir();
  const login = await runCli(['login', '--key-stdin'], { env: mock.env(), kitHome, input: `${USER_KEY}\n` });
  assert.equal(login.code, 0, login.stdout);
  return kitHome;
}
const sha256 = (text) => `sha256:${crypto.createHash('sha256').update(text, 'utf8').digest('hex')}`;
const methods = (mock) => mock.state.mcpCalls.map((call) => call.method);

// The same requests, in the same order, so the raw lines can be compared byte for byte.
async function session(bridge, { modern = false } = {}) {
  const meta = modern ? { _meta: MODERN } : {};
  if (modern) await bridge.request('server/discover', { _meta: MODERN });
  else await bridge.request('initialize', INIT);
  await bridge.request('ping', meta);
  for (const method of PASSED) await bridge.request(method, { uri: 'skill://junis-demo/SKILL.md', ...meta });
  await bridge.request('prompts/list', meta);
  await bridge.request('resources/subscribe', { uri: 'junis://guide', ...meta });
  return [...bridge.raw];
}

describe('a default installation (JUNIS_KIT_SERVER_SKILLS unset)', () => {
  test('asks the server nothing and waits for nothing, even when the server serves skills', async () => {
    // A server whose server/discover never answers: a bridge that asked would hold the handshake for 3 s.
    const mock = await mockWith({ serverSkills: true, discover: () => new Promise(() => {}) });
    for (const lazy of [false, true]) {
      const bridge = plainBridge({ env: mock.env(), lazy });
      const started = Date.now();
      const init = await bridge.request('initialize', INIT);
      assert.ok(Date.now() - started < 1500, `handshake took ${Date.now() - started} ms`);
      assert.deepEqual(init.result.capabilities, { tools: { listChanged: true } });
      const discover = await bridge.request('server/discover', { _meta: MODERN });
      assert.deepEqual(discover.result.capabilities, { tools: {} });
      for (const method of PASSED) {
        assert.deepEqual((await bridge.request(method, { uri: 'junis://guide' })).error, { code: -32601, message: `Method not found: ${method}` });
      }
    }
    assert.deepEqual(methods(mock), [], 'no request reached the server');
    // Full mode still lists the catalogue as before: the only requests are the ones the bridge always made.
    const kitHome = await loggedInHome(mock);
    mock.state.mcpCalls.length = 0; // the login's own list_organizations call
    const full = plainBridge({ env: mock.env(), kitHome });
    await full.request('initialize', INIT);
    await full.request('tools/list');
    await full.callTool('list_agents', {});
    assert.deepEqual(methods(mock), ['tools/list', 'tools/call']);
  });

  test('"0" is the same as unset, and a server with skills changes nothing', async () => {
    const on = await mockWith({ serverSkills: true });
    const off = await mockWith();
    const unset = await session(plainBridge({ env: on.env() }));
    assert.deepEqual(await session(bridgeFor({ env: on.env({ JUNIS_KIT_SERVER_SKILLS: '0' }) })), unset);
    assert.deepEqual(await session(plainBridge({ env: off.env() })), unset);
    assert.deepEqual(methods(on), []);
  });
});

describe('relay on, upstream without skills (the server default)', () => {
  test('initialize, discover and every other method are byte-identical to a bridge that never asks', async () => {
    const mock = await mockWith();
    for (const modern of [false, true]) {
      for (const lazy of [false, true]) {
        const probing = await session(bridgeFor({ env: mock.env(), lazy }), { modern });
        const never = await session(plainBridge({ env: mock.env(), lazy }), { modern });
        assert.deepEqual(probing, never, `modern=${modern} lazy=${lazy}`);
      }
    }
    // What a legacy client is told is exactly what it was told before: tools and nothing else.
    const init = JSON.parse((await session(bridgeFor({ env: mock.env() })))[0]).result;
    assert.deepEqual(Object.keys(init), ['protocolVersion', 'capabilities', 'serverInfo', 'instructions']);
    assert.deepEqual(init.capabilities, { tools: { listChanged: true } });
    const discover = JSON.parse((await session(bridgeFor({ env: mock.env() }), { modern: true }))[0]).result;
    assert.deepEqual(discover.capabilities, { tools: {} });
    // The server was asked how it is configured, and nothing else was sent to it.
    assert.ok(methods(mock).every((method) => method === 'server/discover'), methods(mock).join(','));
  });

  test('the resource and skills methods answer "Method not found" as before', async () => {
    const mock = await mockWith();
    const bridge = bridgeFor({ env: mock.env() });
    await bridge.request('initialize', INIT);
    for (const method of PASSED) {
      const response = await bridge.request(method, { uri: 'junis://guide' });
      assert.deepEqual(response.error, { code: -32601, message: `Method not found: ${method}` });
    }
  });

  test('capabilities the bridge does not pass (tasks, unknown extensions, odd values) are ignored', async () => {
    const later = {
      _meta: {},
      supportedVersions: ['2026-07-28', '2027-01-01'],
      capabilities: {
        tools: { listChanged: false },
        resources: { subscribe: true },
        tasks: { requests: { tools: { call: {} } } },
        extensions: { 'io.modelcontextprotocol/tasks': {}, 'x-vendor/thing': 5, [SKILLS]: 'yes' },
        surprise: [1, 2, 3],
      },
      resultType: 'complete',
    };
    const mock = await mockWith({ discover: later });
    const reference = await mockWith();
    const got = await session(bridgeFor({ env: mock.env() }));
    const want = await session(bridgeFor({ env: reference.env() }));
    assert.deepEqual(got, want);
    const modernGot = await session(bridgeFor({ env: mock.env() }), { modern: true });
    const modernWant = await session(bridgeFor({ env: reference.env() }), { modern: true });
    assert.deepEqual(modernGot, modernWant);
  });

  test('a server that fails, times out or answers nonsense is treated as having no skills', async () => {
    const reference = await mockWith();
    const want = await session(bridgeFor({ env: reference.env() }));
    const cases = [
      () => ({ status: 500, body: 'Internal Server Error' }),
      () => ({ status: 200, body: 'not json at all' }),
      () => ({ body: { error: { code: -32601, message: 'Method not found' } } }),
      () => ({ body: { result: { resultType: 'input_required', capabilities: { resources: {}, extensions: { [SKILLS]: {} } } } } }),
    ];
    for (const discover of cases) {
      const mock = await mockWith({ discover });
      assert.deepEqual(await session(bridgeFor({ env: mock.env() })), want);
    }
    // A server that does not answer: the client still gets its handshake, in about the probe's time limit.
    const mock = await mockWith({ discover: () => new Promise(() => {}) });
    mock.state.serverSkills = true;
    const bridge = bridgeFor({ env: mock.env() });
    const started = Date.now();
    const init = await bridge.request('initialize', INIT);
    assert.ok(Date.now() - started < 6000, `took ${Date.now() - started} ms`);
    assert.deepEqual(init.result.capabilities, { tools: { listChanged: true } });
  });

  test('a client that sends before the handshake is answered gets its answers in the order it sent them', async () => {
    // A slow server/discover holds the handshake; doctor writes initialize and tools/list at once and reads two lines.
    const mock = await mockWith({ discover: () => new Promise((resolve) => setTimeout(() => resolve({ status: 500, body: 'slow' }), 400)) });
    for (const lazy of [true, false]) {
      const bridge = bridgeFor({ env: mock.env(), lazy });
      bridge.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: INIT });
      bridge.send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
      bridge.send({ jsonrpc: '2.0', id: 3, method: 'ping', params: {} });
      await bridge.request('ping', {}, 4);
      while (bridge.raw.length < 4) await new Promise((resolve) => setTimeout(resolve, 20));
      const order = bridge.raw.map((line) => JSON.parse(line).id);
      // As before the relay (checked against the bridge without it): the handshake first, then the pings, which are
      // answered at once, then tools/list, which goes through an await even in lazy mode.
      assert.deepEqual(order, [1, 3, 4, 2], `lazy=${lazy}`);
    }
  });

  test('a host that cannot be reached at all gets the same answers', async () => {
    const want = await session(plainBridge());
    const got = await session(bridgeFor({ env: { JUNIS_MCP_URL: 'http://127.0.0.1:9/mcp', JUNIS_API_BASE: 'http://127.0.0.1:9/api/external' } }));
    assert.deepEqual(got, want);
  });
});

describe('tools are untouched by the pass-through', () => {
  // tools/list (full and lazy, both protocol eras) and a call of every tool in the captured catalogue,
  // against a server with skills off and one with skills on: the bridge must write the same bytes.
  async function toolTraffic(serverSkills, { lazy, modern, relay = true }) {
    const mock = await mockWith({ serverSkills });
    const kitHome = await loggedInHome(mock);
    const bridge = (relay ? bridgeFor : plainBridge)({ env: mock.env(), kitHome, lazy });
    const meta = modern ? { _meta: MODERN } : undefined;
    if (modern) await bridge.request('server/discover', { _meta: MODERN });
    else await bridge.request('initialize', INIT);
    await bridge.request('tools/list', meta ? { ...meta } : {});
    if (lazy) {
      for (const tool of catalogue) await bridge.callTool('junis_describe_tool', { name: tool.name }, meta?._meta);
      await bridge.callTool('junis_find_tools', { query: 'skill' }, meta?._meta);
      await bridge.callTool('junis_read_tool', { name: 'list_agents', arguments: {} }, meta?._meta);
      await bridge.callTool('junis_read_tool', { name: 'get_guide', arguments: {} }, meta?._meta);
    } else {
      for (const tool of catalogue) await bridge.callTool(tool.name, {}, meta?._meta);
    }
    await bridge.callTool('junis_lint_instruction', { text: 'Use {missing}.' }, meta?._meta);
    // The mock hands out fresh ids for what it creates; nothing else may differ.
    return bridge.raw.slice(1).map((line) => line.replace(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g, '<uuid>'));
  }

  for (const lazy of [false, true]) {
    for (const modern of [false, true]) {
      test(`${lazy ? 'lazy' : 'full'} mode, ${modern ? '2026-07-28' : 'legacy'} client`, async () => {
        const reference = await toolTraffic(true, { lazy, modern, relay: false });
        assert.ok(reference.length > catalogue.length, `${reference.length} lines`);
        for (const [name, traffic] of [['relay on, server skills off', await toolTraffic(false, { lazy, modern })], ['relay on, server skills on', await toolTraffic(true, { lazy, modern })]]) {
          assert.equal(traffic.length, reference.length, name);
          for (let i = 0; i < reference.length; i += 1) assert.equal(traffic[i], reference[i], `${name}: line ${i}`);
        }
      });
    }
  }
});

describe('upstream with skills on', () => {
  test('the handshake adds resources and the skills extension, and nothing else changes', async () => {
    const off = await mockWith();
    const on = await mockWith({ serverSkills: true });
    const plain = (await bridgeFor({ env: off.env() }).request('initialize', INIT)).result;
    const init = (await bridgeFor({ env: on.env() }).request('initialize', INIT)).result;
    assert.deepEqual(init.capabilities, { tools: { listChanged: true }, resources: {}, extensions: { [SKILLS]: {} } });
    assert.deepEqual({ ...init, capabilities: plain.capabilities }, plain);
    const discover = (await bridgeFor({ env: on.env() }).request('server/discover', { _meta: MODERN })).result;
    assert.deepEqual(discover.capabilities, { tools: {}, resources: {}, extensions: { [SKILLS]: {} } });
    // directoryRead is passed on only when the server offers it.
    on.state.directoryRead = true;
    const withDirectories = (await bridgeFor({ env: on.env() }).request('initialize', INIT)).result;
    assert.deepEqual(withDirectories.capabilities.extensions, { [SKILLS]: { directoryRead: true } });
  });

  test('the server is asked once per connection', async () => {
    const mock = await mockWith({ serverSkills: true });
    const bridge = bridgeFor({ env: mock.env() });
    await bridge.request('initialize', INIT);
    await bridge.request('server/discover', { _meta: MODERN });
    await bridge.request('skills/list');
    await bridge.request('resources/list');
    assert.equal(methods(mock).filter((method) => method === 'server/discover').length, 1);
  });

  test('a stateless client that never discovers still gets them, after one question to the server', async () => {
    const mock = await mockWith({ serverSkills: true });
    const bridge = bridgeFor({ env: mock.env(), lazy: true });
    const list = await bridge.request('skills/list', { _meta: MODERN });
    assert.equal(list.result.resultType, 'complete');
    assert.equal(list.result.skills.length, 2);
    assert.deepEqual(methods(mock), ['server/discover', 'skills/list']);
  });

  test('skills/list and skills/get carry the server\'s entries unchanged, shaped for the client\'s protocol', async () => {
    const mock = await mockWith({ serverSkills: true });
    const legacy = bridgeFor({ env: mock.env() });
    await legacy.request('initialize', INIT);
    const list = (await legacy.request('skills/list')).result;
    assert.deepEqual(Object.keys(list), ['skills'], 'no resultType, ttlMs, cacheScope or upstream serverInfo for a legacy client');
    const demo = list.skills.find((entry) => entry.frontmatter.name === 'junis-demo');
    assert.deepEqual(demo.resources.map((file) => file.uri), ['skill://junis-demo/SKILL.md', 'skill://junis-demo/references/notes.md']);
    const got = (await legacy.request('skills/get', { uri: 'skill://junis-demo/SKILL.md' })).result;
    assert.deepEqual(got.skill, demo);

    const modern = bridgeFor({ env: mock.env() });
    const modernList = (await modern.request('skills/list', { _meta: MODERN })).result;
    assert.equal(modernList.resultType, 'complete');
    assert.equal(modernList.ttlMs, 0);
    assert.equal(modernList.cacheScope, 'private');
    assert.equal(modernList._meta, undefined, 'the server names itself; to the client the server is the bridge');
    assert.deepEqual(modernList.skills, list.skills);
    // The client's own _meta (its protocol version) is not forwarded; the bridge speaks to the server itself.
    const forwarded = mock.state.mcpCalls.filter((call) => call.method === 'skills/list').at(-1);
    assert.equal(forwarded.protocol, '2026-07-28');
    assert.equal(forwarded.params._meta['io.modelcontextprotocol/clientInfo'].name, 'junis-kit');
  });

  test('skill files arrive byte for byte, so the digest in the manifest still matches', async () => {
    const mock = await mockWith({ serverSkills: true });
    const bridge = bridgeFor({ env: mock.env() });
    await bridge.request('initialize', INIT);
    const { skills } = (await bridge.request('skills/list')).result;
    for (const entry of skills) {
      for (const file of entry.resources) {
        const read = await bridge.request('resources/read', { uri: file.uri });
        const [content] = read.result.contents;
        assert.equal(content.text, MOCK_SKILL_FILES[file.uri]);
        assert.equal(sha256(content.text), file.digest, file.uri);
        assert.equal(Buffer.byteLength(content.text), file.size);
      }
    }
    // The server checks the Mcp-Name header against the uri; a non-ASCII uri travels encoded.
    const read = mock.state.mcpCalls.filter((call) => call.method === 'resources/read');
    assert.ok(read.every((call) => call.mcpName), 'every read names its resource');
  });

  test('a uri that is not plain ASCII is sent in the header\'s base64 form', async () => {
    const mock = await mockWith({ serverSkills: true });
    const bridge = bridgeFor({ env: mock.env() });
    const response = await bridge.request('resources/read', { uri: 'skill://junis-demo/참고.md', _meta: MODERN });
    // Not found (no such file), but not refused for a header mismatch.
    assert.equal(response.error.code, -32602);
    const call = mock.state.mcpCalls.find((entry) => entry.method === 'resources/read');
    assert.equal(call.mcpName, `=?base64?${Buffer.from('skill://junis-demo/참고.md').toString('base64')}?=`);
  });

  test('a resource longer than the tool-result limit is cut with a note, like a tool result', async () => {
    const mock = await mockWith({ serverSkills: true });
    const bridge = bridgeFor({ env: mock.env() });
    await bridge.request('initialize', INIT);
    const [content] = (await bridge.request('resources/read', { uri: 'junis://guide' })).result.contents;
    assert.ok(MOCK_GUIDE.length > MAX_RESULT_CHARS);
    assert.equal(content.text.slice(0, MAX_RESULT_CHARS), MOCK_GUIDE.slice(0, MAX_RESULT_CHARS));
    assert.match(content.text.slice(MAX_RESULT_CHARS), new RegExp(`truncated ${MOCK_GUIDE.length - MAX_RESULT_CHARS} characters`));
    assert.match(content.text, /get_guide/);
    assert.equal(content.uri, 'junis://guide');
  });

  test('server errors reach the client with their code, message and data', async () => {
    const mock = await mockWith({ serverSkills: true });
    const bridge = bridgeFor({ env: mock.env() });
    await bridge.request('initialize', INIT);
    const unknownSkill = await bridge.request('skills/get', { uri: 'skill://nope/SKILL.md' });
    assert.deepEqual(unknownSkill.error, { code: -32602, message: 'Unknown skill URI: skill://nope/SKILL.md' });
    const unknownFile = await bridge.request('resources/read', { uri: 'skill://nope/SKILL.md' });
    assert.deepEqual(unknownFile.error, { code: -32602, message: "Resource not found: 'skill://nope/SKILL.md'", data: { uri: 'skill://nope/SKILL.md' } });
    // Not offered by this server: refused here without asking it.
    const directory = await bridge.request('resources/directory/read', { uri: 'skill://junis-demo' });
    assert.equal(directory.error.code, -32601);
    assert.ok(!methods(mock).includes('resources/directory/read'));
    // The server going away mid-session is an internal error, and the bridge keeps answering.
    await mock.close();
    const gone = await bridge.request('skills/list');
    assert.equal(gone.error.code, -32603);
    assert.match(gone.error.message, /Junis MCP server/);
    assert.deepEqual((await bridge.request('ping')).result, {});
  });

  test('directories are passed when the server offers directoryRead', async () => {
    const mock = await mockWith({ serverSkills: true });
    mock.state.directoryRead = true;
    const bridge = bridgeFor({ env: mock.env() });
    await bridge.request('initialize', INIT);
    const listing = (await bridge.request('resources/directory/read', { uri: 'skill://junis-demo/references' })).result;
    assert.deepEqual(listing.resources.map((entry) => entry.uri), ['skill://junis-demo/references/notes.md']);
  });

  test('the switch JUNIS_KIT_SERVER_SKILLS=0 keeps the bridge as it was, server skills or not', async () => {
    const on = await mockWith({ serverSkills: true });
    const off = await mockWith();
    const got = await session(bridgeFor({ env: on.env({ JUNIS_KIT_SERVER_SKILLS: '0' }) }));
    const want = await session(bridgeFor({ env: off.env() }));
    assert.deepEqual(got, want);
    assert.deepEqual(methods(on), [], 'not even asked');
  });
});
