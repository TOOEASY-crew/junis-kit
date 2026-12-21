// Short-lived keys (login --browser --short-lived): a 24-hour key that renews itself with a one-time refresh token.
// The platform's refresh endpoint is played here by a small server.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { after, beforeEach, describe, test } from 'node:test';
import path from 'node:path';
import { runCli, tempDir } from './helpers/harness.mjs';
import { startMockJunis } from './helpers/mock-junis.mjs';
import { freshKeyFor, loadStore, refreshDue, refreshUrl, resolveProfile, revokeRefreshToken, saveProfile, credentialsPath, REFRESH_LOCK_TIMING, setRefreshLockTimingForTests } from '../skills/junis/scripts/lib/config.mjs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import { ExternalApi } from '../skills/junis/scripts/lib/api.mjs';

const OLD = 'jns_user_testkeyold0123456789abcdefgh';
const servers = [];
after(async () => {
  for (const s of servers) await new Promise((r) => s.close(r));
});

// A platform: refresh tokens are one-time; a valid key answers 200 on GET /agents, any other 401.
async function platform({ refreshStatus = 200, delayMs = 0, dropFirstResponse = false } = {}) {
  const state = { refreshes: [], revokes: [], valid: new Set([OLD]), tokens: new Set(['jns_rt_first']), n: 0, seenKeys: [], copies: new Map(), dropped: 0 };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    const send = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (req.url === '/api/public/api-keys/refresh' && req.method === 'POST') {
      state.refreshes.push(body.refresh_token);
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      if (refreshStatus !== 200) return send(refreshStatus, { detail: { error: 'invalid_refresh_token' } });
      // The platform's grace: the same spent token again within a few seconds gets the winner's answer (a copy).
      if (state.copies.has(body.refresh_token)) return send(200, state.copies.get(body.refresh_token));
      if (!state.tokens.delete(body.refresh_token)) return send(401, { detail: { error: 'invalid_refresh_token' } });
      state.n += 1;
      const key = `jns_user_testkeynew${state.n}0123456789abcdefg`;
      const token = `jns_rt_next${state.n}`;
      state.valid.add(key);
      state.tokens.add(token);
      const answer = { kind: 'api_key', api_key: key, refresh_token: token, expires_at: new Date(Date.now() + 86_400_000).toISOString(), refresh_expires_at: '2027-03-01T00:00:00Z' };
      state.copies.set(body.refresh_token, answer);
      if (dropFirstResponse && state.dropped === 0) {
        state.dropped += 1;
        return req.socket.destroy(); // the platform rotated, but the answer never reached the kit
      }
      return send(200, answer);
    }
    if (req.url === '/api/public/api-keys/refresh/revoke' && req.method === 'POST') {
      state.revokes.push(body.refresh_token);
      return send(200, { ok: true });
    }
    if (req.url.startsWith('/api/external/agents')) {
      state.seenKeys.push(req.headers['x-api-key']);
      return state.valid.has(req.headers['x-api-key']) ? send(200, { agents: [] }) : send(401, { detail: 'Invalid or expired API key' });
    }
    return send(404, { detail: 'Not Found' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  servers.push(server);
  const apiBase = `http://127.0.0.1:${server.address().port}/api/external`;
  return { state, apiBase };
}

function store(apiBase, fields = {}) {
  saveProfile('default', {
    env: 'prod', api_key: OLD, api_base: apiBase, mcp_url: apiBase.replace('/api/external', '/mcp'), web_url: 'http://127.0.0.1',
    refresh_token: 'jns_rt_first', key_expires_at: new Date(Date.now() + 60_000).toISOString(), refresh_expires_at: '2027-03-01T00:00:00Z',
    ...fields,
  }, { makeCurrent: true });
}

function profileFor(apiBase) {
  process.env.JUNIS_API_BASE = apiBase;
  return resolveProfile();
}

beforeEach(() => {
  setRefreshLockTimingForTests();
  process.env.JUNIS_KIT_HOME = tempDir();
  for (const name of ['JUNIS_API_KEY', 'JUNIS_PROFILE', 'JUNIS_KIT_AUTH_REREAD', 'JUNIS_ORG_ID']) delete process.env[name];
});

describe('short-lived keys', () => {
  test('the refresh address sits next to the External API', () => {
    assert.equal(refreshUrl('https://api.junis.ai/api/external'), 'https://api.junis.ai/api/public/api-keys/refresh');
    assert.equal(refreshUrl('https://api.junis.ai/api/external/', '/revoke'), 'https://api.junis.ai/api/public/api-keys/refresh/revoke');
  });

  test('a key without a refresh token is never touched and the file is not even read', async () => {
    const { state, apiBase } = await platform();
    store(apiBase, { refresh_token: undefined, key_expires_at: undefined });
    const profile = profileFor(apiBase);
    assert.equal('key_expires_at' in profile, false);
    assert.equal(refreshDue(profile), false);
    fs.rmSync(credentialsPath());                      // gone: a read would find nothing — and none happens
    assert.equal(await freshKeyFor(profile, { field: 'api_base', url: apiBase }, OLD), '');
    assert.deepEqual(state.refreshes, []);
  });

  test('a key near its end is renewed once; the new pair is written owner-only', async () => {
    const { state, apiBase } = await platform();
    store(apiBase);
    const profile = profileFor(apiBase);
    assert.equal(refreshDue(profile), true);
    const key = await freshKeyFor(profile, { field: 'api_base', url: apiBase }, OLD);
    assert.equal(key, 'jns_user_testkeynew10123456789abcdefg');
    assert.deepEqual(state.refreshes, ['jns_rt_first']);
    const saved = loadStore().profiles.default;
    assert.equal(saved.api_key, key);
    assert.equal(saved.refresh_token, 'jns_rt_next1');
    assert.equal(fs.statSync(credentialsPath()).mode & 0o777, 0o600);
    assert.equal(refreshDue(profile), false);           // the profile object follows the new expiry
    assert.equal(fs.readdirSync(process.env.JUNIS_KIT_HOME).filter((f) => f.endsWith('.lock')).length, 0);
  });

  test('two holders renewing at once spend the refresh token once (lock) and both get the new key', async () => {
    const { state, apiBase } = await platform({ delayMs: 150 });
    store(apiBase);
    const a = profileFor(apiBase);
    const b = profileFor(apiBase);
    const [ka, kb] = await Promise.all([
      freshKeyFor(a, { field: 'api_base', url: apiBase }, OLD),
      freshKeyFor(b, { field: 'mcp_url', url: apiBase.replace('/api/external', '/mcp') }, OLD),
    ]);
    assert.equal(ka, kb);
    assert.equal(state.refreshes.length, 1);
  });

  test('a held profile follows another process\'s renewal for six minutes without a 401 (fake clock)', async () => {
    const { state, apiBase } = await platform();
    store(apiBase, { key_expires_at: new Date(Date.now() + 10 * 60_000).toISOString() });
    const held = profileFor(apiBase);
    const api = new ExternalApi({ apiBase, apiKey: OLD, profile: held });
    assert.equal((await api.request('GET', '/agents')).agents.length, 0);
    // Six minutes later another process renewed (the file has the new pair) and the old key stopped working.
    const other = profileFor(apiBase);
    await freshKeyFor(other, { field: 'api_base', url: apiBase }, OLD, { force: true });
    state.valid.delete(OLD);
    held.key_expires_at = new Date(Date.now() - 1000).toISOString();   // the clock moved past the window
    for (let i = 0; i < 3; i += 1) await api.request('GET', '/agents');
    assert.equal(state.refreshes.length, 1);                            // no second spend
    assert.ok(!state.seenKeys.slice(1).includes(OLD), state.seenKeys.join(','));
  });

  test('a rejected key is renewed on the 401 and the same read goes again once', async () => {
    const { state, apiBase } = await platform();
    store(apiBase, { key_expires_at: new Date(Date.now() + 3_600_000).toISOString() });
    state.valid.delete(OLD);                                             // revoked early, expiry still far
    const api = new ExternalApi({ apiBase, apiKey: OLD, profile: profileFor(apiBase) });
    await api.request('GET', '/agents');
    assert.equal(state.refreshes.length, 1);
    assert.equal(state.seenKeys.length, 2);
  });

  test('a refused refresh token says to log in again and is dropped from the file', async () => {
    const { apiBase } = await platform({ refreshStatus: 401 });
    store(apiBase);
    await assert.rejects(freshKeyFor(profileFor(apiBase), null, OLD), (err) => err.code === 'refresh_rejected' && /--short-lived/.test(err.hint));
    assert.equal(loadStore().profiles.default.refresh_token, undefined);
    assert.equal(loadStore().profiles.default.api_key, OLD);
  });

  test('a platform that turned the feature off: keep the key while it works, then ask for a login', async () => {
    const { apiBase } = await platform({ refreshStatus: 404 });
    store(apiBase);
    assert.equal(await freshKeyFor(profileFor(apiBase), null, OLD), '');
    store(apiBase, { key_expires_at: new Date(Date.now() - 1000).toISOString() });
    await assert.rejects(freshKeyFor(profileFor(apiBase), null, OLD), (err) => err.code === 'refresh_unavailable');
  });

  test('keys from the environment or a flag never refresh', async () => {
    const { state, apiBase } = await platform();
    store(apiBase);
    process.env.JUNIS_API_KEY = OLD;
    const profile = profileFor(apiBase);
    assert.equal('key_expires_at' in profile, false);
    assert.equal(await freshKeyFor({ ...profile, key_expires_at: new Date(0).toISOString() }, null, OLD, { force: true }), '');
    assert.deepEqual(state.refreshes, []);
  });

  test('logout revokes the refresh token first', async () => {
    const { state, apiBase } = await platform();
    store(apiBase);
    assert.equal(await revokeRefreshToken('default'), true);
    assert.deepEqual(state.revokes, ['jns_rt_first']);
    store(apiBase, { refresh_token: undefined });
    assert.equal(await revokeRefreshToken('default'), false);
    assert.equal(state.revokes.length, 1);
  });
});

describe('login --browser --short-lived', () => {
  const approve = (mock) => {
    for (const entry of mock.state.keyRequests.values()) Object.assign(entry, { status: 'approved', approvedAt: Date.now() });
  };
  const credentials = (kitHome) => JSON.parse(fs.readFileSync(path.join(kitHome, 'credentials.json'), 'utf8')).profiles.default;

  async function login(mock, args) {
    const kitHome = tempDir();
    const env = mock.env();
    const first = await runCli(['login', '--browser', '--wait-seconds', '1', ...args], { env, kitHome });
    assert.equal(first.json.status, 'waiting_for_approval', first.stdout);
    approve(mock);
    const done = await runCli(['login', '--browser', '--wait-seconds', '5', ...args], { env, kitHome });
    assert.equal(done.json.connected, true, done.stdout);
    return { kitHome, env, done };
  }

  test('without the flag the request and the stored profile are as before', async () => {
    const mock = await startMockJunis();
    servers.push({ close: (cb) => mock.close().then(cb, cb) });
    mock.state.shortLivedKeys = true;
    const { kitHome, done } = await login(mock, []);
    assert.equal(done.json.short_lived, undefined);
    assert.equal('refresh_token' in credentials(kitHome), false);
    assert.equal('key_expires_at' in credentials(kitHome), false);
  });

  test('a platform that offers it: the refresh token is stored owner-only next to the key, and a plain login clears it', async () => {
    const mock = await startMockJunis();
    servers.push({ close: (cb) => mock.close().then(cb, cb) });
    mock.state.shortLivedKeys = true;
    const { kitHome, env, done } = await login(mock, ['--short-lived']);
    assert.equal(done.json.short_lived, true);
    assert.ok(done.json.key_expires_at);
    assert.ok(!JSON.stringify(done.json).includes('jns_rt_'), 'the refresh token is never printed');
    const saved = credentials(kitHome);
    assert.equal(saved.refresh_token, 'jns_rt_mockfirst');
    assert.equal(fs.statSync(path.join(kitHome, 'credentials.json')).mode & 0o777, 0o600);
    // A later pasted key replaces the login: the old refresh token must not renew the new key.
    const pasted = await runCli(['login', '--key-stdin'], { env, kitHome, input: `${saved.api_key}\n` });
    assert.equal(pasted.code, 0, pasted.stdout);
    assert.equal('refresh_token' in credentials(kitHome), false);
  });

  test('a platform without it issues the usual key and says so', async () => {
    const mock = await startMockJunis();
    servers.push({ close: (cb) => mock.close().then(cb, cb) });
    const { kitHome, done } = await login(mock, ['--short-lived']);
    assert.match(done.json.note, /does not offer short-lived keys/);
    assert.equal('refresh_token' in credentials(kitHome), false);
  });

  test('--short-lived without --browser is a usage error', async () => {
    const result = await runCli(['login', '--key-stdin', '--short-lived'], { kitHome: tempDir(), input: 'x\n' });
    assert.equal(result.code, 2);
    assert.equal(result.json.error, 'usage');
  });

  // (review 2026-12-13) The platform rotated but its answer was lost on the way (timeout, dropped connection). The
  // spent token is still in the file; the platform answers it with the same new pair only for a few seconds, and after
  // that reads it as theft and revokes the whole login. So the kit asks again at once, inside that window.
  test('a lost refresh answer is asked for again at once, inside the platform\'s grace window', async () => {
    const { state, apiBase } = await platform({ dropFirstResponse: true });
    store(apiBase);
    const profile = profileFor(apiBase);
    const key = await freshKeyFor(profile, { field: 'api_base', url: apiBase }, OLD);
    assert.equal(key, 'jns_user_testkeynew10123456789abcdefg');
    assert.deepEqual(state.refreshes, ['jns_rt_first', 'jns_rt_first']);
    const saved = loadStore().profiles.default;
    assert.equal(saved.api_key, key);
    assert.equal(saved.refresh_token, 'jns_rt_next1');
  });
});

// (2026-12-21) A renewal killed mid-way (SIGKILL, OOM: the platform rotated, the answer never arrived, the finally never
// ran) leaves its lock and the spent token behind. Measured before: the next command waited 40 s and failed with
// refresh_busy although the key still worked, and the one after broke the lock at 45 s and replayed the token outside
// the platform's 10-second grace — the whole login revoked and logged as theft.
describe('a renewal lock left behind', () => {
  const lockPath = () => `${credentialsPath()}.refresh.lock`;
  const exitedPid = () => new Promise((resolve) => {
    const child = spawn(process.execPath, ['-e', '']);
    child.on('exit', () => resolve(child.pid));
  });
  const liveChild = () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
    return child;
  };
  const holder = (pid, host = os.hostname()) => JSON.stringify({ pid, host, nonce: 'x' });

  test('the real timing lets a waiter outlast the stale age', () => {
    assert.ok(REFRESH_LOCK_TIMING.waitMs > REFRESH_LOCK_TIMING.staleMs);
    assert.ok(REFRESH_LOCK_TIMING.staleMs > 17_000);   // longer than a live holder's two requests
  });

  test('a lock whose holder died on this host is taken over at once and the token replayed inside the grace', async () => {
    const { state, apiBase } = await platform({ dropFirstResponse: true });
    store(apiBase);
    // The dead holder's renewal: the platform rotated, the answer was lost.
    await assert.rejects(fetch(apiBase.replace('/api/external', '/api/public/api-keys/refresh'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: 'jns_rt_first' }),
    }));
    fs.writeFileSync(lockPath(), holder(await exitedPid()), { mode: 0o600 });
    const started = Date.now();
    const key = await freshKeyFor(profileFor(apiBase), { field: 'api_base', url: apiBase }, OLD);
    assert.ok(Date.now() - started < 3_000, 'no wait on a dead holder');
    assert.equal(key, 'jns_user_testkeynew10123456789abcdefg');   // the grace copy: the same pair, no revocation
    assert.deepEqual(state.refreshes, ['jns_rt_first', 'jns_rt_first']);
    assert.equal(loadStore().profiles.default.refresh_token, 'jns_rt_next1');
    assert.equal(fs.existsSync(lockPath()), false);
  });

  test('a live holder is waited for; past the wait a still-working key is kept instead of failing', async () => {
    setRefreshLockTimingForTests({ staleMs: 60_000, waitMs: 300 });
    const { state, apiBase } = await platform();
    store(apiBase);
    const child = liveChild();
    try {
      fs.writeFileSync(lockPath(), holder(child.pid), { mode: 0o600 });
      assert.equal(await freshKeyFor(profileFor(apiBase), { field: 'api_base', url: apiBase }, OLD), '');
      assert.deepEqual(state.refreshes, []);
      assert.equal(fs.readFileSync(lockPath(), 'utf8'), holder(child.pid));   // the holder's lock is left alone
      // forced (the platform has just refused the key): there is nothing to fall back on
      await assert.rejects(freshKeyFor(profileFor(apiBase), { field: 'api_base', url: apiBase }, OLD, { force: true }),
        (err) => err.code === 'refresh_busy');
    } finally {
      child.kill();
    }
  });

  test('a lock with no readable holder (an older kit, another host) is taken over after the stale age, within the wait', async () => {
    setRefreshLockTimingForTests({ staleMs: 200, waitMs: 1_500 });
    const { state, apiBase } = await platform();
    store(apiBase);
    for (const text of ['', holder(await exitedPid(), 'another-host')]) {
      fs.writeFileSync(lockPath(), text, { mode: 0o600 });
      store(apiBase, { refresh_token: state.n ? `jns_rt_next${state.n}` : 'jns_rt_first', api_key: state.n ? `jns_user_testkeynew${state.n}0123456789abcdefg` : OLD });
      const current = loadStore().profiles.default.api_key;
      const started = Date.now();
      const key = await freshKeyFor(profileFor(apiBase), { field: 'api_base', url: apiBase }, current);
      assert.ok(Date.now() - started >= 150, 'not before the stale age');
      assert.match(key, /^jns_user_testkeynew/);
      assert.equal(fs.existsSync(lockPath()), false);
    }
    assert.equal(state.refreshes.length, 2);
  });

  test('a holder that outran the stale age does not delete the lock of the process that took over', async () => {
    setRefreshLockTimingForTests({ staleMs: 100, waitMs: 2_000 });
    const { apiBase } = await platform({ delayMs: 400 });
    store(apiBase);
    const a = freshKeyFor(profileFor(apiBase), { field: 'api_base', url: apiBase }, OLD);
    await new Promise((r) => setTimeout(r, 50));
    // Another process takes the (now stale-looking) lock over while A's request is still out.
    await new Promise((r) => setTimeout(r, 150));
    const other = holder(process.pid + 1_000_000);
    fs.rmSync(lockPath(), { force: true });
    fs.writeFileSync(lockPath(), other, { mode: 0o600 });
    await a;
    assert.equal(fs.readFileSync(lockPath(), 'utf8'), other);
  });
});
