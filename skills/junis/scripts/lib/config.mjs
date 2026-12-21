// Credential and profile storage for the Junis kit.
//
// Secrets live in one file (mode 0600) under the kit home directory, never in
// an agent's MCP config. Every agent is configured with the same secret-free
// command, and the bridge/CLI read the credential from here at run time.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KitError, httpRequest, parseJsonSafe } from './http.mjs';
import { kitBuild } from './build-id.mjs';

export const KIT_VERSION = '0.2.0';

// The version the kit reports to the platform: the release plus the fingerprint of the installed scripts
// (semver build metadata), because every commit on main reaches users under the same release string.
export function kitClientVersion() {
  return `${KIT_VERSION}+${kitBuild()}`;
}

export const ENVIRONMENTS = {
  prod: {
    api_base: 'https://api.junis.ai/api/external',
    mcp_url: 'https://mcp.junis.ai/mcp',
    web_url: 'https://junis.ai',
  },
};

export const KEY_PATTERN = /^jns_[a-z]+_[A-Za-z0-9_-]{8,}$/;

export function kitHome() {
  return process.env.JUNIS_KIT_HOME || path.join(os.homedir(), '.junis-kit');
}

export function credentialsPath() {
  return path.join(kitHome(), 'credentials.json');
}

function readJson(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw new Error(`Cannot read ${file}: ${err.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    // A hand-edited or corrupted file must not take every command down;
    // it is treated as empty, and `logout` can remove it.
    process.stderr.write(`[junis] ${file} is not valid JSON (${err.message}); treating it as empty. Run logout to remove it.\n`);
    return null;
  }
}

// Write through a temp file + rename so a crash never leaves a half-written
// credential file behind, and never a temp file with the key in it either.
function writeJsonPrivate(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // nothing to clean
    }
    throw err;
  }
  fs.chmodSync(file, 0o600);
}

export function loadStore() {
  const store = readJson(credentialsPath());
  if (!store || typeof store !== 'object') return { current: 'default', profiles: {} };
  return { current: store.current || 'default', profiles: store.profiles || {} };
}

export function saveStore(store) {
  writeJsonPrivate(credentialsPath(), store);
}

export function normalizeUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

// Every request to these URLs carries the API key, so plain http is refused
// unless it stays on this machine (tests and local development).
export function assertSecureUrl(url, label) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new KitError(`${label} is not a valid URL: ${url}`, { code: 'bad_url', hint: 'Unset the override to use the default, or give a full https URL.' });
  }
  if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname))) return url;
  throw new KitError(`${label} must use https, got ${parsed.protocol}//${parsed.host}`, {
    code: 'insecure_url',
    hint: 'The request carries the API key. Use an https URL, or unset the override to use the default.',
  });
}

// The hosts the key may be sent to without being asked: the platform's own
// domain and this machine. Anything else (a staging copy, a proxy) needs
// JUNIS_ALLOW_CUSTOM_HOST=1, and is then named in junis_status, doctor and the
// bridge's log, so a stored or exported override cannot quietly redirect the key.
export const PLATFORM_DOMAIN = 'junis.ai';

export function isPlatformHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  return host === PLATFORM_DOMAIN || host.endsWith(`.${PLATFORM_DOMAIN}`);
}

export function isLoopbackHost(hostname) {
  return LOOPBACK_HOSTS.has(String(hostname || '').toLowerCase());
}

export function customHostAllowed(env = process.env) {
  return /^(1|true|yes|on)$/i.test(String(env.JUNIS_ALLOW_CUSTOM_HOST || '').trim());
}

// '' for a platform or loopback URL; the host name when it is anything else.
export function customHostOf(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return '';
  }
  return isPlatformHost(parsed.hostname) || isLoopbackHost(parsed.hostname) ? '' : parsed.host;
}

export function assertAllowedHost(url, label) {
  const host = customHostOf(url);
  if (!host || customHostAllowed()) return url;
  throw new KitError(`${label} points at ${host}, which is not ${PLATFORM_DOMAIN} or this machine`, {
    code: 'host_not_allowed',
    hint: `The request would carry the API key. Unset the override (or run logout if the address was saved by an earlier login) to use ${PLATFORM_DOMAIN}, or set JUNIS_ALLOW_CUSTOM_HOST=1 to send the key to ${host} on purpose.`,
  });
}

// One warning naming every custom host in use, or '' when the key stays on the platform.
export function customHostWarning(profile) {
  const hosts = [...new Set([customHostOf(profile.api_base), customHostOf(profile.mcp_url), customHostOf(profile.web_url)].filter(Boolean))];
  if (!hosts.length) return '';
  return `The key is sent to ${hosts.join(', ')} instead of ${PLATFORM_DOMAIN} (JUNIS_ALLOW_CUSTOM_HOST=1).`;
}

function checkedUrl(url, label) {
  return assertAllowedHost(assertSecureUrl(normalizeUrl(url), label), label);
}

// Environment variables win over the stored profile so CI and one-off runs
// never have to touch the credential file.
export function resolveProfile(overrides = {}) {
  const store = loadStore();
  const name = overrides.profile || process.env.JUNIS_PROFILE || store.current || 'default';
  const saved = store.profiles[name] || {};
  // One public environment. JUNIS_API_BASE / JUNIS_MCP_URL / JUNIS_WEB_URL
  // (below) point the kit elsewhere; a host outside junis.ai or this machine
  // also needs JUNIS_ALLOW_CUSTOM_HOST=1.
  const envName = 'prod';
  const defaults = ENVIRONMENTS.prod;
  // Stored URLs belong to the environment they were saved for; a profile saved
  // for a former environment falls back to the defaults.
  // A login passes storedUrls: false so only this run's overrides count: a plain
  // login after an override login goes back to the defaults instead of sending
  // the new key to the old host (the bridge keeps what the last login saved).
  const stored = overrides.storedUrls !== false && (!saved.env || saved.env === envName) ? saved : {};
  return {
    name,
    env: envName,
    api_key: overrides.api_key || process.env.JUNIS_API_KEY || saved.api_key || '',
    key_source: overrides.api_key ? 'flag' : process.env.JUNIS_API_KEY ? 'env' : saved.api_key ? 'file' : 'none',
    // Checked in the order the value was chosen: a saved address that is no longer
    // allowed fails with the same message as an override, never a silent default.
    api_base: checkedUrl(overrides.api_base || process.env.JUNIS_API_BASE || stored.api_base || defaults.api_base, 'JUNIS_API_BASE'),
    mcp_url: checkedUrl(overrides.mcp_url || process.env.JUNIS_MCP_URL || stored.mcp_url || defaults.mcp_url, 'JUNIS_MCP_URL'),
    web_url: checkedUrl(overrides.web_url || process.env.JUNIS_WEB_URL || stored.web_url || defaults.web_url, 'JUNIS_WEB_URL'),
    organization_id: overrides.organization_id || process.env.JUNIS_ORG_ID || saved.organization_id || '',
    organization_name: saved.organization_name || '',
    organization_slug: saved.organization_slug || '',
    saved_at: saved.saved_at || '',
    // A short-lived key (login --browser --short-lived) renews itself shortly before this time (freshKeyFor).
    ...(saved.refresh_token && !overrides.api_key && !process.env.JUNIS_API_KEY ? { key_expires_at: saved.key_expires_at || '' } : {}),
  };
}

// A profile named for one call, such as a partner key kept next to the user's
// own key. Its stored key and organization are used as saved: JUNIS_API_KEY
// and JUNIS_ORG_ID describe the profile in use and must not leak into this one.
export function resolveStoredProfile(name) {
  const store = loadStore();
  const saved = Object.hasOwn(store.profiles, name) ? store.profiles[name] : null;
  if (!saved?.api_key) {
    throw new KitError(`No key is stored under the profile "${name}"`, {
      code: 'unknown_profile',
      hint: `The user stores one with \`login --profile ${name} --from-clipboard\` in a terminal. Stored profiles: ${Object.keys(store.profiles).join(', ') || 'none'}.`,
    });
  }
  const profile = resolveProfile({ profile: name, api_key: saved.api_key });
  return {
    ...profile,
    key_source: 'file',
    organization_id: saved.organization_id || '',
    ...(saved.refresh_token ? { key_expires_at: saved.key_expires_at || '' } : {}),
  };
}

// Read-modify-write of the store under a lock file, so two logins finishing at
// the same moment (for different profiles) cannot drop each other's key.
function withStoreLock(fn) {
  const lock = `${credentialsPath()}.lock`;
  try {
    fs.mkdirSync(path.dirname(lock), { recursive: true, mode: 0o700 });
  } catch (err) {
    if (['EACCES', 'EPERM', 'EROFS'].includes(err.code)) return fn(); // a read-only folder: nothing to coordinate
    throw err;
  }
  // The lock is held for milliseconds; a long wait means a process died holding it.
  const deadline = Date.now() + 3_000;
  let held = false;
  while (!held) {
    try {
      fs.closeSync(fs.openSync(lock, 'wx', 0o600));
      held = true;
    } catch (err) {
      if (['EACCES', 'EPERM', 'EROFS'].includes(err.code)) return fn();
      if (err.code !== 'EEXIST') throw err;
      try {
        // A lock older than 10 seconds was left by a process that died. It is moved
        // aside under a unique name, so only one waiting process breaks a given lock.
        if (Date.now() - fs.statSync(lock).mtimeMs > 10_000) {
          const aside = `${lock}.${process.pid}.${Date.now()}.stale`;
          fs.renameSync(lock, aside);
          fs.rmSync(aside, { force: true });
        }
      } catch {
        // gone already, or another process moved it first
      }
      if (Date.now() > deadline) break; // never block a login for good: go ahead without it
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try {
    return fn();
  } finally {
    if (held) fs.rmSync(lock, { force: true });
  }
}

export function saveProfile(name, fields, { makeCurrent = false } = {}) {
  return withStoreLock(() => saveProfileUnlocked(name, fields, { makeCurrent }));
}

function saveProfileUnlocked(name, fields, { makeCurrent }) {
  const store = loadStore();
  const next = { ...(store.profiles[name] || {}), ...fields, saved_at: new Date().toISOString() };
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
  store.profiles[name] = next;
  // Saving under another name keeps a second key without taking over: the
  // profile in use changes only when it has no key of its own — or when the
  // caller stores the user's own key (a plain login, makeCurrent).
  if (makeCurrent || store.current === name || !store.profiles[store.current]?.api_key) store.current = name;
  saveStore(store);
  return next;
}

// Whether a rejected stored key may be read again from the file once (JUNIS_KIT_AUTH_REREAD=0 turns it off). Only a
// key that came from the file: a key from the environment or a flag is the caller's, and a candidate being checked
// by `connect` is not stored yet.
export function mayRereadKey(profile, env = process.env) {
  if (String(env.JUNIS_KIT_AUTH_REREAD ?? '').trim() === '0') return false;
  return profile?.key_source === 'file' && typeof profile.name === 'string' && profile.name !== '';
}

// ── Short-lived keys (login --browser --short-lived) ─────────────────────────────────────────────
// The platform hands out a 24-hour key with a one-time refresh token. Shortly before the key ends — or when the
// platform rejects it — freshKeyFor trades the refresh token for a new key and a new refresh token, under a lock
// file of its own, so two processes on one machine (a CLI and the bridge) never spend the same refresh token
// (the platform would read the second spend as theft and revoke the whole login). The new pair is written
// through the same temp-file + rename as a login. A key that has no refresh token is never touched.
export const REFRESH_AHEAD_MS = 5 * 60_000;

// https://api.junis.ai/api/external → https://api.junis.ai/api/public/api-keys/refresh
export function refreshUrl(apiBase, suffix = '') {
  const url = new URL(apiBase);
  url.pathname = url.pathname.replace(/\/external\/?$/, `/public/api-keys/refresh${suffix}`);
  return url.toString();
}

export function refreshDue(profile, now = Date.now()) {
  const at = Date.parse(profile?.key_expires_at || '');
  return Number.isFinite(at) && at - now <= REFRESH_AHEAD_MS;
}

function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// One refresh at a time on this machine. The lock is held for at most two HTTP requests (≤ 17 s). It names its holder
// (pid, host, a nonce): a lock whose holder died on this host (SIGKILL, OOM — the finally never ran) is taken over at once,
// so the next command replays the spent token while the platform's 10-second grace still answers it with the same new
// pair. A lock without a readable holder (an older kit, another host on a shared home) is stale after 45 seconds, and
// a waiter waits longer than that, so it can always take such a lock over (2026-12-21: it gave up at 40 s, never).
export const REFRESH_LOCK_TIMING = Object.freeze({ staleMs: 45_000, waitMs: 50_000 });
let lockTiming = REFRESH_LOCK_TIMING;
// Tests only: shorter waits. Called with nothing, back to the real timing.
export function setRefreshLockTimingForTests(timing) {
  lockTiming = timing ? { ...REFRESH_LOCK_TIMING, ...timing } : REFRESH_LOCK_TIMING;
}

function readLockText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

// true only when the holder is surely gone: same host, a pid that is not ours, and no such process.
function lockHolderDead(text) {
  let holder;
  try {
    holder = JSON.parse(text);
  } catch {
    return false;
  }
  if (!holder || holder.host !== os.hostname() || !Number.isInteger(holder.pid) || holder.pid <= 0) return false;
  if (holder.pid === process.pid) return false;
  try {
    process.kill(holder.pid, 0);
    return false; // alive (or a reused pid): fall back to the age rule
  } catch (err) {
    return err.code === 'ESRCH'; // EPERM = alive under another user
  }
}

async function withRefreshLock(fn) {
  const lock = `${credentialsPath()}.refresh.lock`;
  try {
    fs.mkdirSync(path.dirname(lock), { recursive: true, mode: 0o700 });
  } catch (err) {
    if (['EACCES', 'EPERM', 'EROFS'].includes(err.code)) return fn();
    throw err;
  }
  const mine = JSON.stringify({ pid: process.pid, host: os.hostname(), nonce: `${Date.now()}-${Math.random().toString(36).slice(2)}` });
  const deadline = Date.now() + lockTiming.waitMs;
  let held = false;
  while (!held) {
    try {
      const fd = fs.openSync(lock, 'wx', 0o600);
      try {
        fs.writeSync(fd, mine);
      } finally {
        fs.closeSync(fd);
      }
      held = true;
    } catch (err) {
      if (['EACCES', 'EPERM', 'EROFS'].includes(err.code)) return fn();
      if (err.code !== 'EEXIST') throw err;
      try {
        const seen = readLockText(lock);
        // An empty file is a holder between create and write: only the age rule may take it.
        const stale = (seen && lockHolderDead(seen)) || Date.now() - fs.statSync(lock).mtimeMs > lockTiming.staleMs;
        if (stale) {
          const aside = `${lock}.${process.pid}.${Date.now()}.stale`;
          fs.renameSync(lock, aside);
          if (seen !== null && readLockText(aside) !== seen) {
            // Another process took the stale lock over between our read and our move: what we moved is its live
            // lock. Put it back unless a third one already holds the name.
            try {
              fs.linkSync(aside, lock);
            } catch {
              // someone holds it now: they wait on each other as before
            }
          }
          fs.rmSync(aside, { force: true });
          continue;
        }
      } catch {
        // gone already, or another process moved it first
      }
      if (Date.now() > deadline) {
        throw new KitError('Another process is renewing the Junis key and did not finish', {
          code: 'refresh_busy',
          hint: 'Try the command again in a minute.',
        });
      }
      await sleepMs(50);
    }
  }
  try {
    return await fn();
  } finally {
    // Only our own lock: one taken over from us (we ran past the stale age) belongs to its new holder.
    if (readLockText(lock) === mine) fs.rmSync(lock, { force: true });
  }
}

function adopt(profile, saved) {
  if (saved.key_expires_at) profile.key_expires_at = saved.key_expires_at;
  else delete profile.key_expires_at;
}

const RELOGIN_HINT = 'The short-lived key can no longer renew itself. The user logs in again from a terminal: login --browser --short-lived (the junis_connect tool with method "browser" signs in with an ordinary long-lived key instead).';

// The key to use instead of `currentKey` for this profile, or '' to keep it. A long-running command holds the key it
// started with; the stored key may have been replaced meanwhile (a login in another window, another process's refresh).
// With `host` ({ field: 'api_base' | 'mcp_url', url }) only a key stored for that same address: a login in another
// window may have saved the new key for another host under the same name, and that key never goes to this one. Only a key from the credential file
// with a refresh token stored next to it ever refreshes; with `host` ({ field, url }) only a key stored for that
// same address. A newer key already in the file (another process renewed it, or a login) is used as it is.
// force: the platform has just rejected currentKey — renew now instead of waiting for the expiry window.
export async function freshKeyFor(profile, host, currentKey, { force = false, now = Date.now } = {}) {
  if (!mayRereadKey(profile)) return '';
  if (!force && !refreshDue(profile, now())) return '';
  const pick = () => {
    const store = loadStore();
    const saved = Object.hasOwn(store.profiles, profile.name) ? store.profiles[profile.name] : null;
    if (!saved?.api_key || (host && saved[host.field] !== host.url)) return null;
    return saved;
  };
  const ready = (saved) => {
    if (!saved) return '';
    if (saved.api_key !== currentKey) {
      adopt(profile, saved);
      return saved.api_key;
    }
    return null; // the same key: renewing is up to the caller
  };
  let saved = pick();
  const found = ready(saved);
  if (found !== null) return found;
  if (!saved.refresh_token || saved.api_base !== profile.api_base) return '';
  const stillValid = Date.parse(saved.key_expires_at || '') > now();
  return withRefreshLock(async () => {
    saved = pick();
    const again = ready(saved);
    if (again !== null) return again;
    if (!saved.refresh_token || saved.api_base !== profile.api_base) return '';
    const expired = !(Date.parse(saved.key_expires_at || '') > now());
    const send = () => httpRequest('POST', refreshUrl(profile.api_base), {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refresh_token: saved.refresh_token }),
      // Shorter than the platform's 10-second grace: a lost answer is asked for again while the copy still exists
      // (a slow first attempt is harmless — the second waits on the platform and gets the same pair).
      timeoutMs: 8_000,
    });
    let response;
    try {
      response = await send();
    } catch {
      // The platform may have renewed already and only the answer was lost (timeout, dropped connection). The spent
      // token gets the same new pair for a few seconds only; after that the platform reads it as theft and revokes the
      // whole login. So ask again at once, still under the lock.
      try {
        await sleepMs(250);
        response = await send();
      } catch (err) {
        if (force || expired) throw err;
        return ''; // the key still works: try again on the next request
      }
    }
    const data = parseJsonSafe(response.text);
    if (response.status === 200 && typeof data?.api_key === 'string' && typeof data?.refresh_token === 'string') {
      const next = saveProfile(profile.name, {
        api_key: data.api_key,
        refresh_token: data.refresh_token,
        key_expires_at: data.expires_at || undefined,
        refresh_expires_at: data.refresh_expires_at || undefined,
      });
      adopt(profile, next);
      return data.api_key;
    }
    if (response.status === 401) {
      // The refresh token is spent, expired or revoked: drop it so no later command spends a request on it.
      saveProfile(profile.name, { refresh_token: undefined, refresh_expires_at: undefined });
      throw new KitError('The platform refused to renew the short-lived key', { code: 'refresh_rejected', status: 401, hint: RELOGIN_HINT });
    }
    if (response.status === 404) {
      // A platform without short-lived keys (turned off): the key works until it ends, then a new login is needed.
      if (force || expired) {
        throw new KitError('This platform no longer renews short-lived keys', { code: 'refresh_unavailable', status: 401, hint: RELOGIN_HINT });
      }
      return '';
    }
    if (force || expired) {
      throw new KitError(`The short-lived key could not be renewed (HTTP ${response.status})`, {
        code: 'refresh_failed',
        status: response.status,
        hint: 'Try the command again in a minute. If it keeps failing, log in again: login --browser --short-lived.',
      });
    }
    return '';
  }).catch((err) => {
    // (2026-12-21) The lock stayed busy past the wait. While the key still works, keep using it — the renewal is the
    // next request's job — instead of failing a command that needed no renewal yet.
    if (err?.code === 'refresh_busy' && !force && stillValid) return '';
    throw err;
  });
}

// logout: the refresh token is revoked on the platform first (best effort), so a copy of the credential file
// left somewhere cannot renew itself. true when the platform confirmed, false otherwise or when there is none.
export async function revokeRefreshToken(name) {
  const store = loadStore();
  const saved = Object.hasOwn(store.profiles, name) ? store.profiles[name] : null;
  if (!saved?.refresh_token || !saved.api_base) return false;
  try {
    const response = await httpRequest('POST', refreshUrl(assertAllowedHost(assertSecureUrl(normalizeUrl(saved.api_base), 'JUNIS_API_BASE'), 'JUNIS_API_BASE'), '/revoke'), {
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refresh_token: saved.refresh_token }),
      timeoutMs: 10_000,
    });
    return response.status === 200;
  } catch {
    return false;
  }
}

export function deleteProfile(name) {
  return withStoreLock(() => deleteProfileUnlocked(name));
}

function deleteProfileUnlocked(name) {
  const store = loadStore();
  // An unreadable file counts as a profile to remove.
  const existed = Boolean(store.profiles[name]) || (Object.keys(store.profiles).length === 0 && fs.existsSync(credentialsPath()));
  delete store.profiles[name];
  // Removing the key in use leaves no key in use: another stored key (such as
  // a partner key) is never picked up without being asked for.
  if (Object.keys(store.profiles).length === 0) {
    try {
      fs.unlinkSync(credentialsPath());
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  } else {
    saveStore(store);
  }
  return existed;
}

// Only ever show enough of a key to recognise it.
export function maskKey(key) {
  if (!key) return '';
  const match = /^(jns_[a-z]+_)(.*)$/.exec(key);
  if (!match) return '***';
  return `${match[1]}${match[2].slice(0, 4)}…(${key.length} chars)`;
}

export function isUserLevelKey(key) {
  return /^jns_user_/.test(key || '');
}

export function loginUrl(profile) {
  return `${profile.web_url}/settings/api-keys`;
}
