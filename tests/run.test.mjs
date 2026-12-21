import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { runCli, startBridge, tempDir } from './helpers/harness.mjs';
import { USER_KEY, startMockJunis } from './helpers/mock-junis.mjs';

// Mock servers are closed after all tests, so a failing assertion reports as a
// failure instead of leaving a live server that keeps the run from ending.
const servers = [];
after(async () => {
  for (const mock of servers) await mock.close().catch(() => {});
});

async function setup(options) {
  const mock = await startMockJunis(options);
  servers.push(mock);
  const kitHome = tempDir();
  const env = mock.env({ JUNIS_KIT_POLL_MS: '150' });
  const login = await runCli(['login', '--key-stdin'], { env, kitHome, input: `${USER_KEY}\n` });
  assert.equal(login.code, 0, login.stdout);
  await runCli(['org', 'use', 'globex'], { env, kitHome });
  return { mock, kitHome, env };
}

function userMessages(mock) {
  return [...mock.state.sessions.values()].flatMap((session) => session.messages).filter((message) => message.event_type === 'user_message');
}

describe('running a squad from the command line', () => {
  test('a quick run returns the answer and the session id', async () => {
    const { mock, kitHome, env } = await setup();
    const result = await runCli(['run', 'orchestrator', '이번 주 트렌드 요약해줘'], { env, kitHome });
    assert.equal(result.code, 0, result.stdout);
    assert.equal(result.json.status, 'completed');
    assert.match(result.json.response, /이번 주 트렌드 요약해줘/);
    assert.match(result.json.session_id, /^[0-9a-f-]{36}$/);
    await mock.close();
  });

  test('a named agent is resolved and called directly', async () => {
    const { mock, kitHome, env } = await setup();
    const result = await runCli(['run', 'digestwriter', 'check'], { env, kitHome });
    assert.equal(result.json.agent, 'DigestWriter');
    assert.ok(mock.state.requests.some((entry) => /^POST \/agents\/aaaaaaaa/.test(entry.route)));
    await mock.close();
  });

  test('an unknown agent name lists the agents that exist', async () => {
    const { mock, kitHome, env } = await setup();
    const result = await runCli(['run', 'nobody', 'hi'], { env, kitHome });
    assert.equal(result.code, 5); // agent_not_resolved: not found
    assert.ok(result.json.detail.candidates.includes('DigestWriter'));
    await mock.close();
  });

  test('the session id is chosen before sending, so the platform uses it', async () => {
    const { mock, kitHome, env } = await setup();
    const id = '33333333-3333-4333-8333-333333333333';
    const result = await runCli(['run', 'orchestrator', 'hello', '--session', id], { env, kitHome });
    assert.equal(result.json.session_id, id);
    assert.ok(mock.state.sessions.has(id));
    await mock.close();
  });

  test('a long run handed back as running can be waited for without re-sending', async () => {
    const { mock, kitHome, env } = await setup({ runDelayMs: 1200 });
    const first = await runCli(['run', 'orchestrator', 'long job', '--no-wait'], { env, kitHome });
    assert.equal(first.code, 0);
    assert.equal(first.json.status, 'running');
    assert.match(first.json.next_step, /Do not send the message again/);

    const waited = await runCli(['session', 'wait', first.json.session_id, '--wait-seconds', '10'], { env, kitHome });
    assert.equal(waited.json.status, 'completed', waited.stdout);
    assert.match(waited.json.response, /long job/);
    assert.equal(userMessages(mock).length, 1, 'the request reached the platform exactly once');
    await mock.close();
  });

  test('a dropped connection is followed on the platform instead of failing', async () => {
    const { mock, kitHome, env } = await setup({ runDelayMs: 700, dropAfterMs: 100 });
    const result = await runCli(['run', 'orchestrator', 'survive the drop', '--wait-seconds', '15'], { env, kitHome });
    assert.equal(result.code, 0, result.stdout);
    assert.equal(result.json.status, 'completed');
    assert.equal(result.json.recovered, true);
    assert.match(result.json.response, /survive the drop/);
    assert.equal(userMessages(mock).length, 1);
    await mock.close();
  });

  test('a single agent run is followed by the session id the kit chose, also with --no-wait', async () => {
    // Older platform versions: the single-agent endpoint ignored the
    // caller's id, so the kit refused --no-wait and could not follow the run.
    const { mock, kitHome, env } = await setup({ runDelayMs: 600 });
    const started = await runCli(['run', 'digestwriter', 'check', '--no-wait'], { env, kitHome });
    assert.equal(started.code, 0, started.stdout);
    assert.equal(started.json.status, 'running');
    assert.match(started.json.session_id, /^[0-9a-f-]{36}$/);
    const done = await runCli(['session', 'wait', started.json.session_id, '--wait-seconds', '5'], { env, kitHome });
    assert.equal(done.json.status, 'completed', done.stdout);
    assert.match(done.json.response, /check/);
    assert.equal(userMessages(mock).length, 1, 'sent exactly once');
    await mock.close();
  });

  test('outside a terminal a single agent run returns within the wait with a followable id, and is never resent', async () => {
    // An agent's shell kills a command after about two minutes, so the command
    // line must answer within the wait it was given.
    // The run lasts long enough that a loaded machine's start-up time cannot reach it (a 1.5 s run against a
    // 1.4 s bound passed or failed by how fast node started).
    const { mock, kitHome, env } = await setup({ runDelayMs: 8000 });
    const started = Date.now();
    const result = await runCli(['run', 'digestwriter', 'slow', '--wait-seconds', '0.2'], { env, kitHome });
    assert.ok(Date.now() - started < 7000, 'returned before the run finished');
    assert.equal(result.json.status, 'running', result.stdout);
    assert.match(result.json.session_id, /^[0-9a-f-]{36}$/);
    assert.match(result.json.next_step, /Do not send the message again/);
    const again = await runCli(['run', 'digestwriter', 'slow', '--session', result.json.session_id, '--no-wait'], { env, kitHome });
    assert.equal(again.json.already_running, true, again.stdout);
    assert.equal(userMessages(mock).length, 1, 'sent exactly once');
    await mock.close();
  });

  test('a dropped connection on a single agent is followed on the platform to its answer', async () => {
    const { mock, kitHome, env } = await setup({ runDelayMs: 700, dropAfterMs: 100 });
    const result = await runCli(['run', 'digestwriter', 'drop me'], { env, kitHome });
    assert.equal(result.code, 0, result.stdout);
    assert.equal(result.json.status, 'completed');
    assert.equal(result.json.recovered, true);
    assert.match(result.json.response, /drop me/);
    assert.doesNotMatch(result.stdout, /not_started|safe to send/);
    assert.equal(userMessages(mock).length, 1, 'the run was sent exactly once');
    await mock.close();
  });

  test('a chosen session id that is never seen on the platform is not reported as safe to resend', async () => {
    // Before: a --session owned by another user runs in a separate session on the
    // platform; after a dropped connection the kit saw no such session and said
    // "safe to send it again", which starts a second billed run.
    const foreign = '11111111-2222-4333-8444-555555555555';
    const { mock, kitHome, env } = await setup({ runDelayMs: 400, dropAfterMs: 100 });
    mock.state.foreignSessions = new Set([foreign]);
    const result = await runCli(['run', 'orchestrator', 'hello', '--session', foreign], { env, kitHome });
    assert.equal(result.json.status, 'unknown', result.stdout);
    assert.doesNotMatch(result.stdout, /not_started|safe to send/);
    assert.match(result.json.note, /list_sessions/);
    assert.equal(userMessages(mock).length, 1, 'sent once');
    await mock.close();
  });

  test('a message containing key=value text is sent as written', async () => {
    const { mock, kitHome, env } = await setup();
    const result = await runCli(['run', 'orchestrator', 'KPI=매출', '이번', '주', '요약해줘'], { env, kitHome });
    assert.equal(result.json.status, 'completed', result.stdout);
    assert.equal(userMessages(mock)[0].content, 'KPI=매출 이번 주 요약해줘');
    await mock.close();
  });

  test('status of a session this key cannot see is a clear not-found', async () => {
    const { mock, kitHome, env } = await setup();
    const result = await runCli(['session', 'status', '44444444-4444-4444-8444-444444444444'], { env, kitHome });
    assert.equal(result.code, 5); // not_found
    assert.equal(result.json.error, 'not_found');
    await mock.close();
  });

  test('the message can come from a file', async () => {
    const { mock, kitHome, env } = await setup();
    const fs = await import('node:fs');
    const path = await import('node:path');
    const file = path.join(tempDir(), 'brief.md');
    fs.writeFileSync(file, 'Line one\nLine "two" with {braces}\n');
    const result = await runCli(['run', 'orchestrator', `@${file}`], { env, kitHome });
    assert.match(result.json.response, /Line "two" with \{braces\}/);
    await mock.close();
  });
});

describe('running a squad through the bridge', () => {
  test('a run that outlasts the wait returns a handle, and the handle returns the answer', async () => {
    const { mock, kitHome, env } = await setup({ runDelayMs: 1500 });
    const bridge = startBridge({ env, kitHome, lazy: true });
    const started = await bridge.callTool('junis_run', { message: 'weekly report', wait_seconds: 0 });
    assert.equal(started.isError, false);
    assert.equal(started.data.status, 'running');

    const early = await bridge.callTool('junis_run_status', { session_id: started.data.session_id, wait_seconds: 0 });
    assert.equal(early.data.status, 'running');

    const done = await bridge.callTool('junis_run_status', { session_id: started.data.session_id, wait_seconds: 10 });
    assert.equal(done.data.status, 'completed');
    assert.match(done.data.response, /weekly report/);
    assert.equal(userMessages(mock).length, 1);
    await bridge.close();
    await mock.close();
  });

  test('a run budget is sent only when given (lower-only on the platform)', async () => {
    const { mock, kitHome, env } = await setup();
    const bridge = startBridge({ env, kitHome, lazy: true });
    await bridge.callTool('junis_run', { message: 'budgeted', max_llm_calls: 12, wait_seconds: 10 });
    await bridge.callTool('junis_run', { message: 'unbudgeted', wait_seconds: 10 });
    const sent = mock.state.requests.filter((r) => r.route.includes('completions')).map((r) => r.body);
    assert.equal(sent[0].max_llm_calls, 12);
    assert.equal('max_llm_calls' in sent[1], false);
    await bridge.close();
    await mock.close();
  });

  test('a run started elsewhere can be picked up from the platform', async () => {
    const { mock, kitHome, env } = await setup();
    const first = await runCli(['run', 'orchestrator', 'from the terminal'], { env, kitHome });
    const bridge = startBridge({ env, kitHome, lazy: true });
    const picked = await bridge.callTool('junis_run_status', { session_id: first.json.session_id, wait_seconds: 0 });
    assert.equal(picked.data.status, 'completed');
    assert.match(picked.data.response, /from the terminal/);
    await bridge.close();
    await mock.close();
  });

  test('the wait is capped below the shortest client tool timeout', async () => {
    const { mock, kitHome, env } = await setup({ runDelayMs: 300 });
    const bridge = startBridge({ env, kitHome, lazy: true });
    const list = await bridge.request('tools/list');
    const schema = list.result.tools.find((tool) => tool.name === 'junis_run').inputSchema;
    assert.ok(schema.properties.wait_seconds.maximum < 60, 'Codex stops waiting for a tool after 60 seconds by default');
    await bridge.close();
    await mock.close();
  });
});

// A stored key replaced while a command runs (a login in another window, a key reissued on the web): the command
// reads the file once more when the platform rejects its key, and goes on with the new key — reads only.
describe('a key replaced while a command runs', () => {
  const NEW_KEY = 'jns_user_testkey_second_0123456789';

  function replaceStoredKey(kitHome, key) {
    const file = path.join(kitHome, 'credentials.json');
    const store = JSON.parse(fs.readFileSync(file, 'utf8'));
    store.profiles[store.current].api_key = key;
    fs.writeFileSync(file, JSON.stringify(store));
  }

  async function waitWhileKeyChanges(env, { replaceFile }) {
    // The run stays open long enough for a slow machine, and the key changes only after `session wait` has asked
    // once with the key it started with — a fixed 400 ms let a loaded machine finish the run (exit 0) or start the
    // wait after the swap (it then read the new key), so the REREAD=0 case passed or failed by timing.
    const { mock, kitHome } = await setup({ runDelayMs: 6000 });
    const first = await runCli(['run', 'orchestrator', 'long job', '--no-wait'], { env: { ...mock.env({ JUNIS_KIT_POLL_MS: '150' }), ...env }, kitHome });
    assert.equal(first.json.status, 'running');
    const statusRoute = `GET /sessions/${first.json.session_id}/status`;
    const askedBefore = mock.state.requests.filter((r) => r.route === statusRoute).length;
    const waiting = runCli(['session', 'wait', first.json.session_id, '--wait-seconds', '20'], { env: { ...mock.env({ JUNIS_KIT_POLL_MS: '150' }), ...env }, kitHome });
    for (let i = 0; i < 200 && mock.state.requests.filter((r) => r.route === statusRoute).length <= askedBefore; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    mock.state.validKeys = new Set([NEW_KEY]);
    if (replaceFile) replaceStoredKey(kitHome, NEW_KEY);
    const waited = await waiting;
    await mock.close();
    return waited;
  }

  test('session wait goes on with the key stored meanwhile', async () => {
    const waited = await waitWhileKeyChanges({}, { replaceFile: true });
    assert.equal(waited.code, 0, waited.stdout);
    assert.equal(waited.json.status, 'completed');
  });

  test('with the same key in the file, the rejection ends the command as before', async () => {
    const waited = await waitWhileKeyChanges({}, { replaceFile: false });
    assert.equal(waited.code, 3, waited.stdout);
    assert.equal(waited.json.error, 'unauthorized');
  });

  test('JUNIS_KIT_AUTH_REREAD=0 keeps the key the command started with', async () => {
    const waited = await waitWhileKeyChanges({ JUNIS_KIT_AUTH_REREAD: '0' }, { replaceFile: true });
    assert.equal(waited.code, 3, waited.stdout);
  });

  test('a write is not sent again, on the External API or the hosted server; a read through the hosted server is', async () => {
    const { mock, kitHome } = await setup();
    const savedHome = process.env.JUNIS_KIT_HOME;
    process.env.JUNIS_KIT_HOME = kitHome;
    try {
      const { ExternalApi } = await import('../skills/junis/scripts/lib/api.mjs');
      const { RemoteMcp, unwrapToolResult } = await import('../skills/junis/scripts/lib/mcp-remote.mjs');
      const profile = { name: 'default', key_source: 'file' };
      replaceStoredKey(kitHome, NEW_KEY);
      mock.state.validKeys = new Set([NEW_KEY]);
      const sent = (pattern) => mock.state.origins.filter((entry) => pattern.test(entry.path)).length;

      const api = new ExternalApi({ apiBase: mock.apiBase, apiKey: USER_KEY, profile });
      await assert.rejects(() => api.request('POST', '/agents', { body: { name: 'x' } }), (err) => err.status === 401);
      assert.equal(sent(/\/agents$/), 1, 'a POST went once');
      assert.ok(Array.isArray((await api.request('GET', '/agents')).items ?? []), 'a GET went again with the new key');
      assert.equal(api.apiKey, NEW_KEY);

      const before = sent(/^\/mcp$/);
      const write = await new RemoteMcp({ url: mock.mcpUrl, apiKey: USER_KEY, profile }).callTool('create_agent', { name: 'x' });
      assert.equal(write.isError, true);
      assert.equal(sent(/^\/mcp$/) - before, 1, 'a tool that changes data went once');
      const read = await new RemoteMcp({ url: mock.mcpUrl, apiKey: USER_KEY, profile }).callTool('list_agents', {});
      assert.equal(unwrapToolResult(read).ok, true, 'a list_ tool went again with the new key');

      const fromEnv = new RemoteMcp({ url: mock.mcpUrl, apiKey: USER_KEY, profile: { name: 'default', key_source: 'env' } });
      assert.equal((await fromEnv.callTool('list_agents', {})).isError, true, 'a key from the environment is never replaced');
    } finally {
      if (savedHome === undefined) delete process.env.JUNIS_KIT_HOME;
      else process.env.JUNIS_KIT_HOME = savedHome;
      await mock.close();
    }
  });

  // Review 2026-12-13: a login in another window may store the new key for another host under the same profile name.
  // The rejected request's host never receives it.
  test('a key stored meanwhile for another host is never sent to this one', async () => {
    const { mock, kitHome } = await setup();
    const savedHome = process.env.JUNIS_KIT_HOME;
    process.env.JUNIS_KIT_HOME = kitHome;
    try {
      const { ExternalApi } = await import('../skills/junis/scripts/lib/api.mjs');
      const { RemoteMcp } = await import('../skills/junis/scripts/lib/mcp-remote.mjs');
      const profile = { name: 'default', key_source: 'file' };
      const file = path.join(kitHome, 'credentials.json');
      const store = JSON.parse(fs.readFileSync(file, 'utf8'));
      Object.assign(store.profiles[store.current], { api_key: NEW_KEY, api_base: 'https://api.junis.ai/api/external', mcp_url: 'https://mcp.junis.ai/mcp' });
      fs.writeFileSync(file, JSON.stringify(store));
      mock.state.validKeys = new Set([NEW_KEY]);
      const keysSeen = () => mock.state.origins.length;

      const api = new ExternalApi({ apiBase: mock.apiBase, apiKey: USER_KEY, profile });
      const before = keysSeen();
      await assert.rejects(() => api.request('GET', '/agents'), (err) => err.status === 401);
      assert.equal(keysSeen() - before, 1, 'the GET was not sent again');
      assert.equal(api.apiKey, USER_KEY);

      const mcp = new RemoteMcp({ url: mock.mcpUrl, apiKey: USER_KEY, profile });
      const read = await mcp.callTool('list_agents', {}).catch((err) => ({ isError: true, err }));
      assert.equal(read.isError, true);
      assert.equal(mcp.apiKey, USER_KEY, 'the key stored for another host stays with that host');
    } finally {
      if (savedHome === undefined) delete process.env.JUNIS_KIT_HOME;
      else process.env.JUNIS_KIT_HOME = savedHome;
      await mock.close();
    }
  });
});

// Platform EXT-I03 (2026-12-10): JUNIS_KIT_BACKGROUND_RUNS=1 sends `background: true` with an Idempotency-Key and follows the run;
// the one resend reuses the key, so a platform that already took the request never starts a second run. Default off = unchanged.
describe('background runs with an idempotency key (JUNIS_KIT_BACKGROUND_RUNS)', () => {
  async function setupBg(options, on = true) {
    const mock = await startMockJunis(options);
    servers.push(mock);
    const kitHome = tempDir();
    const env = mock.env({ JUNIS_KIT_POLL_MS: '150', ...(on ? { JUNIS_KIT_BACKGROUND_RUNS: '1' } : {}) });
    const login = await runCli(['login', '--key-stdin'], { env, kitHome, input: `${USER_KEY}\n` });
    assert.equal(login.code, 0, login.stdout);
    await runCli(['org', 'use', 'globex'], { env, kitHome });
    return { mock, kitHome, env };
  }
  const runRequests = (mock) => mock.state.requests.filter((entry) => /completions$/.test(entry.route));

  test('off by default: no background field and no key', async () => {
    const { mock, kitHome, env } = await setupBg({ backgroundRuns: 'new' }, false);
    const result = await runCli(['run', 'orchestrator', 'hello'], { env, kitHome });
    assert.equal(result.json.status, 'completed', result.stdout);
    assert.equal(runRequests(mock)[0].body.background, undefined);
    assert.deepEqual(mock.state.idempotencyKeys, []);
    assert.equal(mock.state.backgroundStarts, 0);
    await mock.close();
  });

  for (const target of ['orchestrator', 'digestwriter']) {
    test(`on: ${target} starts once with one key and is followed to its answer`, async () => {
      const { mock, kitHome, env } = await setupBg({ backgroundRuns: 'new', runDelayMs: 300 });
      const result = await runCli(['run', target, 'hello'], { env, kitHome });
      assert.equal(result.json.status, 'completed', result.stdout);
      assert.match(result.json.response, /done: hello/);
      assert.equal(runRequests(mock)[0].body.background, true);
      assert.equal(mock.state.idempotencyKeys.length, 1);
      assert.match(mock.state.idempotencyKeys[0].key, /^[0-9a-f-]{36}$/);
      assert.equal(mock.state.backgroundStarts, 1);
      await mock.close();
    });
  }

  test('on, older platform: the field is ignored and the answer comes back as before', async () => {
    const { mock, kitHome, env } = await setupBg({ backgroundRuns: 'ignore' });
    const result = await runCli(['run', 'orchestrator', 'hello'], { env, kitHome });
    assert.equal(result.json.status, 'completed', result.stdout);
    assert.equal(userMessages(mock).length, 1);
    await mock.close();
  });

  test('on, background turned off on the platform: sent once more the old way, without the key', async () => {
    const { mock, kitHome, env } = await setupBg({ backgroundRuns: 'disabled' });
    const result = await runCli(['run', 'orchestrator', 'hello'], { env, kitHome });
    assert.equal(result.json.status, 'completed', result.stdout);
    const sent = runRequests(mock);
    assert.equal(sent.length, 2);
    assert.equal(sent[1].body.background, undefined);
    assert.equal(mock.state.idempotencyKeys.length, 1, 'the plain request carries no key');
    assert.equal(userMessages(mock).length, 1);
    await mock.close();
  });

  test('on, the request never arrived: resent once with the same key, one run', async () => {
    const { mock, kitHome, env } = await setupBg({ backgroundRuns: 'new', runDelayMs: 200 });
    mock.state.loseNextBackground = 'before';
    const result = await runCli(['run', 'orchestrator', 'hello'], { env, kitHome });
    assert.equal(result.json.status, 'completed', result.stdout);
    const keys = mock.state.idempotencyKeys.map((entry) => entry.key);
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1], 'the resend reuses the key');
    assert.equal(mock.state.backgroundStarts, 1);
    assert.equal(userMessages(mock).length, 1);
    await mock.close();
  });

  // (2026-12-13) The resend meets the first request still holding the key: 409 outstanding means "still starting", not a
  // failure — the kit keeps following the run (a failed result would invite the user to send it again: a second run).
  test('on, the resend meets 409 outstanding: still followed to the one run, not failed', async () => {
    const { mock, kitHome, env } = await setupBg({ backgroundRuns: 'new', runDelayMs: 200 });
    mock.state.loseNextBackground = 'accepting';
    const result = await runCli(['run', 'orchestrator', 'hello'], { env, kitHome });
    assert.equal(result.json.status, 'completed', result.stdout);
    assert.match(result.json.response, /done: hello/);
    const keys = mock.state.idempotencyKeys.map((entry) => entry.key);
    assert.equal(keys.length, 2);
    assert.equal(keys[0], keys[1]);
    assert.equal(mock.state.backgroundStarts, 1);
    assert.equal(userMessages(mock).length, 1);
    await mock.close();
  });

  test('on, the reply was lost after the run started: followed, never resent', async () => {
    const { mock, kitHome, env } = await setupBg({ backgroundRuns: 'new', runDelayMs: 400 });
    mock.state.loseNextBackground = 'after';
    const result = await runCli(['run', 'orchestrator', 'hello'], { env, kitHome });
    assert.equal(result.json.status, 'completed', result.stdout);
    assert.equal(mock.state.idempotencyKeys.length, 1);
    assert.equal(mock.state.backgroundStarts, 1);
    await mock.close();
  });

  test('on, a session id the caller chose is never resent', async () => {
    const { mock, kitHome, env } = await setupBg({ backgroundRuns: 'new' });
    mock.state.loseNextBackground = 'before';
    const id = '44444444-4444-4444-8444-444444444444';
    const result = await runCli(['run', 'orchestrator', 'hello', '--session', id], { env, kitHome });
    assert.equal(result.json.status, 'unknown', result.stdout);
    assert.equal(mock.state.idempotencyKeys.length, 1);
    assert.equal(mock.state.backgroundStarts, 0);
    await mock.close();
  });
});
