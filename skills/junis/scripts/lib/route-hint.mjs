// Optional user routing hint `X-Junis-Route` for delegated calls (2026-12-13, RUN-D11 ② client side).
//
// A Junis server with EXTERNAL_USER_ROUTE_HINT on lets an organization key that calls on_behalf_of an app user name that
// user in a header, so one user's calls can stay on one pod. Value: "u-" + sha256(`${organizationId}:${onBehalfOf}`)
// hex, first 16 characters — the strings exactly as sent (UTF-8, no trimming), the server's own formula
// (common/external_route_hint.expected_hint). A wrong value is 400 route_hint_mismatch.
//
// Off by default: set JUNIS_ROUTE_HINT=1 only for a server that has the feature on — a server without it answers the
// header with 400 route_header_with_api_key. Off = every request is unchanged.
import { createHash } from 'node:crypto';

export const ROUTE_HINT_ENV = 'JUNIS_ROUTE_HINT';
export const ROUTE_HINT_HEADER = 'X-Junis-Route';

const PATHS = /^\/(v1\/chat\/completions|v1\/warmup|agents\/[^/]+\/completions|sessions(\/.*)?)$/;

export function routeHintEnabled(env = process.env) {
  return ['1', 'true', 'on', 'yes'].includes(String(env[ROUTE_HINT_ENV] || '').trim().toLowerCase());
}

export function routeHint(organizationId, onBehalfOf) {
  return `u-${createHash('sha256').update(`${organizationId}:${onBehalfOf}`, 'utf8').digest('hex').slice(0, 16)}`;
}

// { 'X-Junis-Route': … } for a delegated chat, warm-up or session read; {} otherwise (always {} when switched off).
// path: the External path without /api/external (e.g. /v1/chat/completions).
export function routeHintHeaders(method, path, organizationId, { query = {}, body } = {}, env = process.env) {
  if (!routeHintEnabled(env) || !organizationId || !PATHS.test(String(path || ''))) return {};
  if (String(path).startsWith('/sessions') && String(method).toUpperCase() !== 'GET') return {};
  let parsed = body;
  if (typeof body === 'string') { try { parsed = JSON.parse(body); } catch { parsed = null; } }
  let obo = '';
  for (const source of [query, typeof parsed === 'object' && parsed !== null ? parsed : null]) {
    if (source && typeof source.on_behalf_of === 'string' && source.on_behalf_of) { obo = source.on_behalf_of; break; }
  }
  return obo ? { [ROUTE_HINT_HEADER]: routeHint(organizationId, obo) } : {};
}
