// What a failed command tells its caller besides the message: the exit code and the kind of next step
// (`action` in the error JSON). One table, so the CLI, the error JSON and docs/CLI.md cannot drift apart:
// tests/cli.test.mjs collects every error code written in the scripts and compares the set with this table
// and with the table in docs/CLI.md. No imports: lib/http.mjs reads it for KitError.toJSON().

// Exit codes. 0 success, 1 any other failure, 2 misuse (as before); 3 to 6 name the failures a script can act on.
export const EXIT = Object.freeze({ ok: 0, failed: 1, usage: 2, credentials: 3, permission: 4, not_found: 5, conflict: 6 });

// sign_in: connect again or with another key · fix_input: change the command or its input (this includes sending it
// again with the confirmation the user agreed to) · ask_owner: an organization owner or admin, or the account's
// plan, has to change something · retry_later: the same command can succeed later · none: nothing the caller can do.
export const ACTIONS = Object.freeze(['sign_in', 'fix_input', 'ask_owner', 'retry_later', 'none']);

const S = 'sign_in';
const F = 'fix_input';
const O = 'ask_owner';
const R = 'retry_later';
const N = 'none';

// code -> [action, exit code]. Codes that are not here (a KitError built without one is 'error') get none and 1.
export const ERROR_CODES = Object.freeze({
  // credentials
  unauthorized: [S, EXIT.credentials],
  not_logged_in: [S, EXIT.credentials],
  bad_key: [S, 1],
  no_key_in_clipboard: [S, 1],
  no_clipboard: [S, 1],
  key_not_checked: [R, 1],
  login_expired: [S, 1],
  login_invalid: [S, 1],
  login_host_changed: [S, 1],
  no_pending_login: [S, 1],
  access_denied: [S, 1],
  browser_login_unavailable: [R, 1],
  refresh_rejected: [S, EXIT.credentials],
  refresh_unavailable: [S, EXIT.credentials],
  refresh_failed: [R, 1],
  refresh_busy: [R, 1],
  unknown_profile: [S, 1],
  organization_key: [S, 1],
  // permission, plan, balance
  forbidden: [O, EXIT.permission],
  insufficient_scopes: [O, 1],
  subscription_required: [O, 1],
  payment_required: [O, 1],
  // the thing named does not exist
  not_found: [F, EXIT.not_found],
  agent_not_resolved: [F, EXIT.not_found],
  // the state on the platform disagrees
  conflict: [F, EXIT.conflict],
  // misuse
  usage: [F, EXIT.usage],
  needs_confirmation: [F, EXIT.usage],
  // input
  invalid_request: [F, 1],
  no_organization: [F, 1],
  organization_not_resolved: [F, 1],
  bad_organization_id: [F, 1],
  bad_path: [F, 1],
  bad_json: [F, 1],
  bad_scopes: [F, 1],
  bad_snapshot: [F, 1],
  bad_tool: [F, 1],
  bad_url: [F, 1],
  bad_env_reference: [F, 1],
  env_not_set: [F, 1],
  insecure_url: [F, 1],
  host_not_allowed: [F, 1],
  redirect_refused: [F, 1],
  file_not_found: [F, 1],
  file_too_large: [F, 1],
  empty_body: [F, 1],
  empty_payload: [F, 1],
  empty_instruction: [F, 1],
  empty_content: [F, 1],
  body_too_short: [F, 1],
  unknown_tool: [F, 1],
  not_read_only: [F, 1],
  no_agents: [F, 1],
  confirm_cost: [F, 1],
  preview_first: [F, 1],
  // try again later
  rate_limited: [R, 1],
  timeout: [R, 1],
  network: [R, 1],
  mcp_no_reply: [R, 1],
  // nothing the caller can change
  cancelled: [N, 1],
  internal: [N, 1],
  tool_error: [N, 1],
  mcp_error: [N, 1],
  mcp_incomplete: [N, 1],
  unsupported: [N, 1],
  verify_failed: [N, 1],
  backup_failed: [N, 1],
  personal_knowledge_not_confirmed: [N, 1],
  // the HTTP status decides (below)
  api_error: [N, 1],
  mcp_http_error: [N, 1],
});

const BY_STATUS = [
  [(status) => status === 401, S, EXIT.credentials],
  [(status) => status === 403, O, EXIT.permission],
  [(status) => status === 404, F, EXIT.not_found],
  [(status) => status === 409, F, EXIT.conflict],
  [(status) => status === 429 || status >= 500, R, 1],
  [(status) => status >= 400, F, 1],
];

function classify(error) {
  const code = String(error?.code || '');
  const status = Number(error?.status) || 0;
  // A 403 is a permission failure whatever the code says (the hosted server answers 401 and 403 as one code).
  if (status === 403) return [O, EXIT.permission];
  if ((code === 'api_error' || code === 'mcp_http_error') && status) {
    const row = BY_STATUS.find(([matches]) => matches(status));
    if (row) return [row[1], row[2]];
  }
  return ERROR_CODES[code] || [N, 1];
}

// The `action` of an error object or a KitError.
export function actionFor(error) {
  return classify(error)[0];
}

// The process exit code for a failure. JUNIS_KIT_LEGACY_EXIT=1 keeps the 0.1.0 codes (2 for misuse, 1 for the rest).
export function exitCodeFor(error, env = process.env) {
  const code = String(error?.code || '');
  if (env.JUNIS_KIT_LEGACY_EXIT === '1') return code === 'usage' || code === 'needs_confirmation' ? EXIT.usage : 1;
  return classify(error)[1];
}
