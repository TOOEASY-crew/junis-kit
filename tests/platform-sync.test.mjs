// Final platform sync (2026-12-14): the kit side of the platform changes that closed last.
// - lintInstruction decides every brace run the way the platform's own check does (the seven inputs where they used to differ);
// - junis_run sends max_cost_usd / session_metadata / contract only when given;
// - the new wiki actions send the platform's request shapes; redact and undo_run never act without confirmation.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { lintInstruction } from '../skills/junis/scripts/lib/lint.mjs';
import { explainError } from '../skills/junis/scripts/lib/errors.mjs';
import { nearToolNames } from '../skills/junis/scripts/lib/mcp-remote.mjs';
import { runCli, tempDir } from './helpers/harness.mjs';
import { ORG_KEY, startMockJunis } from './helpers/mock-junis.mjs';

// The platform's answers for the inputs where the kit used to differ (rule, line, text) — captured from the platform's lint.
const PLATFORM_VECTORS = [
  [' {{{{app:b_ccurrent_time?}}1$$-x{{?$\nartifact. ', [['optional-key', 1, '{{{{app:b_ccurrent_time?}}']]],
  ['{user:x?}', [['optional-key', 1, '{user:x?}']]],
  [' ?}1 x}\n-{{AKIAFAKEFAKEFAKEFAKE?}$1artifact.:user:artifact.?b_c\n}}', [['plaintext-secret', 2, 'AKIAFAKE…'], ['optional-key', 2, '{{AKIAFAKEFAKEFAKEFAKE?}']]],
  ['x{user:{{x?}}\na:app:b_c:}}b_c\napp:b_c\n : :}}{{x', [['optional-key', 1, '{{x?}}']]],
  ['{x?}}$a', [['optional-key', 1, '{x?}}']]],
];

describe('lint follows the platform', () => {
  test('optional runs with a prefix or several braces are notes, with the whole run as text', () => {
    for (const [input, expected] of PLATFORM_VECTORS) {
      assert.deepEqual(lintInstruction(input).findings.map((f) => [f.rule, f.line, f.text]), expected, JSON.stringify(input));
    }
  });

  test('earlier behaviour stays: escaped runs are literal, unknown keys are errors, known keys pass', () => {
    assert.equal(lintInstruction('${HOME} and \\{name}').findings.length, 0);
    assert.equal(lintInstruction('{report}').findings[0].rule, 'brace-state-key');
    assert.equal(lintInstruction('{current_time}').findings.length, 0);
    assert.equal(lintInstruction('{artifact.x}').findings[0].rule, 'brace-artifact');
    assert.equal(lintInstruction('{report?}', { allowedKeys: ['report'] }).findings.length, 0);
    assert.equal(lintInstruction('{not a key}').findings.length, 0);
  });

  test('a very long run of braces stays fast', () => {
    const started = Date.now();
    lintInstruction('{'.repeat(50000) + 'x');
    assert.ok(Date.now() - started < 1000);
  });
});

describe('hints and names', () => {
  test('a management confirm token points at the preview route; the map hint is unchanged', () => {
    const mgmt = explainError('422 {"detail":{"error":"confirm_token_required","message":"Call POST /management/confirm-tokens …"}}');
    assert.equal(mgmt.code, 'preview_first');
    assert.match(mgmt.hint, /\/management\/confirm-tokens/);
    assert.match(explainError('{"detail":{"error":"confirm_token_required"}} 422').hint, /\/brain\/ontology\/preview/);
  });

  test('a locked wiki page says not to retry', () => {
    assert.match(explainError('409 {"detail":{"error":"page_locked"}}').hint, /Do not retry/);
  });

  test('a run that failed after its tools ran says not to send it again and where to look (2026-12-16)', () => {
    const body = '409 {"detail":{"error":{"code":"idempotency_run_failed_after_tools","tools_ran":true,"messages_path":"/api/external/sessions/s-1/messages"}}}';
    const { hint } = explainError(body);
    assert.match(hint, /Do not send it again/);
    assert.match(hint, /messages_path/);
    assert.match(hint, /new/);
  });

  test('a save naming a turned-off or unregistered model says to pick an active one (2026-12-16 G1 J3)', () => {
    const { hint } = explainError('422 {"detail":{"error":"model_not_available","model":"x/y","status":"inactive"}}');
    assert.match(hint, /list_llm_models/);
    assert.match(hint, /active/);
  });

  test('near names prefer fewer extra words', () => {
    const tools = ['cancel_agent_optimization', 'create_agent', 'add_sub_agent'].map((name) => ({ name }));
    assert.equal(nearToolNames(tools, 'make_agent')[0], 'create_agent');
  });
});

describe('requests', () => {
  let mock;
  before(async () => {
    mock = await startMockJunis();
  });
  after(() => mock.close());

  async function loggedInHome() {
    const kitHome = tempDir();
    const login = await runCli(['login', '--key-stdin'], { env: mock.env(), kitHome, input: `${ORG_KEY}\n` });
    assert.equal(login.code, 0, login.stdout);
    return kitHome;
  }

  test('run sends the budget only when given', async () => {
    const kitHome = await loggedInHome();
    const before = mock.state.requests.length;
    await runCli(['run', 'orchestrator', 'hello', '--no-wait'], { env: mock.env(), kitHome });
    await runCli(['run', 'orchestrator', 'hello', '--no-wait', '--max-cost-usd', '2.5'], { env: mock.env(), kitHome });
    const sent = mock.state.requests.slice(before).filter((r) => /completions$/.test(r.route)).map((r) => r.body);
    assert.ok(sent.length >= 2, JSON.stringify(sent));
    assert.equal('max_cost_usd' in sent[0], false);
    assert.equal(sent[sent.length - 1].max_cost_usd, 2.5);
  });

  test('wiki lock, runs and undo-run send the platform shapes; redact and undo-run ask first', async () => {
    const kitHome = await loggedInHome();
    const start = mock.state.requests.length;
    await runCli(['wiki', 'lock', 'policies/returns'], { env: mock.env(), kitHome });
    await runCli(['wiki', 'runs', 'sess-1', '--scope', 'me'], { env: mock.env(), kitHome });
    await runCli(['wiki', 'undo-run', 'sess-1'], { env: mock.env(), kitHome });
    const redact = await runCli(['wiki', 'redact', 'policies/returns', '--version', '2'], { env: mock.env(), kitHome });
    const seen = mock.state.requests.slice(start);
    const lock = seen.find((r) => r.route === 'PUT /management/wiki/lock');
    assert.deepEqual(lock.body, { file_key: 'policies/returns', locked: true });
    const runs = seen.find((r) => r.route === 'GET /management/wiki/versions/by-session');
    assert.deepEqual(runs.query, { session_id: 'sess-1', scope: 'me' });
    const undo = seen.find((r) => r.route === 'POST /management/wiki/versions/rollback-session');
    assert.deepEqual(undo.body, { session_id: 'sess-1', dry_run: true });
    assert.equal(seen.some((r) => r.route === 'POST /management/wiki/versions/redact'), false);
    assert.equal(redact.json.status, 'needs_confirmation');
  });
});
