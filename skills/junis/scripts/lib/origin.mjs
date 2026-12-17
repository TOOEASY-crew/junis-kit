// What the kit tells the platform about who is calling, on every request to the hosted MCP server and the
// External API: the name and version of the outermost client (the coding agent hosting the bridge, or the kit
// itself), the hops it passed through, the tool or command being run, and one request id per tool call (a
// correlation id: every platform request made for that call carries the same id). Record-only on the platform:
// it is never used to decide access, billing or limits. Never a message, a file, a path or a user identifier.
// JUNIS_KIT_CLIENT_ORIGIN=0 sends exactly what the kit sent before (no headers, User-Agent junis-kit/<release>).
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import { KIT_VERSION, kitClientVersion } from './config.mjs';

export const CLIENT_NAME_HEADER = 'X-Junis-Client-Name';
export const CLIENT_VERSION_HEADER = 'X-Junis-Client-Version';
export const VIA_HEADER = 'X-Junis-Via';
export const TOOL_HEADER = 'X-Junis-Tool';
export const REQUEST_ID_HEADER = 'X-Request-ID';

// The same limits and characters the hosted server applies to these headers.
const MAX_NAME = 64;
const MAX_VIA = 200;
const MAX_TOOL = 128;
const UNSAFE = /[^A-Za-z0-9 ._+/:(),@-]/g;

export function originEnabled(env = process.env) {
  return !['0', 'false', 'off', 'no'].includes(String(env.JUNIS_KIT_CLIENT_ORIGIN ?? '').trim().toLowerCase());
}

// Header-safe text, the hosted server's rule exactly: only a string; characters outside the allowed set (line breaks
// included) are dropped, runs of spaces become one, then the length is capped.
export function clean(value, max = MAX_NAME) {
  if (typeof value !== 'string') return '';
  return value.replace(UNSAFE, '').split(' ').filter(Boolean).join(' ').slice(0, max).trim();
}

// The bridge serves one host per process.
let host = null;
const calls = new AsyncLocalStorage();

// Called with the host's clientInfo (initialize, or a 2026-07-28 request's _meta). Ignored without a usable name.
export function setHost(info) {
  const name = clean(info?.name);
  if (!name) return;
  host = { name, version: clean(info?.version) };
}

export function currentHost() {
  return host;
}

// Tests only.
export function resetHost() {
  host = null;
}

// Runs fn with this tool call's name and a new request id, so concurrent calls never share them.
export function withCall(tool, fn) {
  return calls.run({ tool: clean(tool, MAX_TOOL), requestId: crypto.randomUUID() }, fn);
}

export function userAgent() {
  return `junis-kit/${originEnabled() ? kitClientVersion() : KIT_VERSION}`;
}

// The clientInfo the kit sends to the hosted server: the host's when known, else the kit's own.
export function clientInfo() {
  if (!originEnabled()) return { name: 'junis-kit', version: KIT_VERSION };
  return host ? { name: host.name, version: host.version } : { name: 'junis-kit', version: kitClientVersion() };
}

export function originHeaders() {
  if (!originEnabled()) return {};
  const self = `junis-kit/${kitClientVersion()}`;
  const headers = host
    ? { [CLIENT_NAME_HEADER]: host.name, ...(host.version ? { [CLIENT_VERSION_HEADER]: host.version } : {}), [VIA_HEADER]: clean(self, MAX_VIA) }
    : { [CLIENT_NAME_HEADER]: 'junis-kit', [CLIENT_VERSION_HEADER]: clean(kitClientVersion()) };
  const call = calls.getStore();
  if (call?.tool) headers[TOOL_HEADER] = call.tool;
  if (call?.requestId) headers[REQUEST_ID_HEADER] = call.requestId;
  return headers;
}
