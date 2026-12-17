// Eval cases are only useful if they are well formed and their results are kept. This holds the case layout the
// eval tool reads, the summary a release commits (scripts/summarize-evals.mjs: numbers and grader names, never a
// prompt or a judge's explanation), and the plugin agent the run-reader case relies on.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { REPO } from './helpers/harness.mjs';
import { evalCaseNames, summarize } from '../scripts/summarize-evals.mjs';

const EVALS = path.join(REPO, 'evals');
const NOT_CASES = new Set(['mocks', 'results', 'history']);
const version = JSON.parse(fs.readFileSync(path.join(REPO, 'kit.json'), 'utf8')).version;
const frontmatter = (text) => /^---\n([\s\S]*?)\n---(\n|$)/.exec(text)?.[1];

describe('eval cases', () => {
  const folders = fs.readdirSync(EVALS, { withFileTypes: true }).filter((entry) => entry.isDirectory() && !NOT_CASES.has(entry.name) && !entry.name.startsWith('.')).map((entry) => entry.name);

  test('every case folder has a prompt with limits and at least one grader of a known type', () => {
    assert.ok(folders.length >= 20);
    for (const name of folders) {
      const prompt = path.join(EVALS, name, 'prompt.md');
      assert.ok(fs.existsSync(prompt), `${name}: prompt.md`);
      const front = frontmatter(fs.readFileSync(prompt, 'utf8'));
      assert.ok(front && /max_turns: \d+/.test(front) && /timeout_seconds: \d+/.test(front), `${name}: max_turns and timeout_seconds`);
      const graders = fs.existsSync(path.join(EVALS, name, 'graders')) ? fs.readdirSync(path.join(EVALS, name, 'graders')).filter((file) => file.endsWith('.md')) : [];
      assert.ok(graders.length > 0, `${name}: at least one grader`);
      for (const grader of graders) {
        const type = /type: (\w+)/.exec(frontmatter(fs.readFileSync(path.join(EVALS, name, 'graders', grader), 'utf8')) || '')?.[1];
        assert.ok(['llm', 'tool_used', 'tool_order', 'regex'].includes(type), `${name}/${grader}: type ${type}`);
      }
    }
    assert.deepEqual(evalCaseNames(), [...folders].sort());
  });

  test('the summary of the newest version names the cases it did not cover', (t) => {
    const histories = fs.existsSync(path.join(EVALS, 'history')) ? fs.readdirSync(path.join(EVALS, 'history')).filter((file) => /^\d+\.\d+\.\d+\.md$/.test(file)) : [];
    assert.ok(histories.length >= 1, 'evals/history holds at least one summary');
    const newest = histories.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).at(-1);
    const text = fs.readFileSync(path.join(EVALS, 'history', newest), 'utf8');
    const covered = new Set([...text.matchAll(/^\| ([a-z0-9-]+) \|/gm)].map((match) => match[1]));
    const uncovered = folders.filter((name) => !covered.has(name));
    // A release before its eval run is allowed (docs/RELEASING.md, step 1); say what is missing instead of failing.
    if (newest !== `${version}.md`) t.diagnostic(`no eval summary for ${version} yet; newest is ${newest}`);
    if (uncovered.length) t.diagnostic(`cases not covered by ${newest}: ${uncovered.join(', ')}`);
  });
});

describe('scripts/summarize-evals.mjs', () => {
  const grader = (name, passed) => ({ name, passed, explanation: `SECRET-EXPLANATION ${name}`, evidence: 'SECRET-EVIDENCE' });
  const run = (passed, cost = 1) => ({ score: passed ? 1 : 0, passed, costUsd: cost, judgeCostUsd: 0.1, error: passed ? null : 'SECRET-ERROR', graders: [grader('a', true), grader('b', passed)] });
  const entry = (name, results, aggregates) => ({ name, dir: `evals/${name}`, promptMarkdown: 'SECRET-PROMPT', arms: { with: results, without: [run(false, 0.5)] }, aggregates });
  const older = { startedAt: '2026-12-01T00:00:00Z', claudeVersion: '2.1.400', cases: [
    entry('case-one', [run(true), run(false)], { score: 0.5, passRate: 0.5, passRateWithout: 0, delta: 0.5 }),
    entry('case-two', [run(true)], { score: 1, passRate: 1, passRateWithout: 0, delta: 1 }),
  ] };
  const rerun = { startedAt: '2026-12-02T00:00:00Z', claudeVersion: '2.1.401', cases: [
    entry('case-one', [run(true), run(true)], { score: 1, passRate: 1, passRateWithout: 0, delta: 1 }),
  ] };

  test('keeps the newest result per case and counts passes the way the eval tool does', () => {
    const { text, cases, missing } = summarize([rerun, older], { version: '9.9.9', build: 'abc123', caseNames: ['case-one', 'case-two', 'case-three'] });
    assert.equal(cases.length, 2);
    assert.equal(cases.find((item) => item.name === 'case-one').passed, true, 'the re-run replaced the older failure');
    assert.deepEqual(missing, ['case-three']);
    assert.match(text, /# Behaviour evals, junis-kit 9\.9\.9/);
    assert.match(text, /scripts build `abc123`/);
    assert.match(text, /Claude Code: 2\.1\.400, 2\.1\.401/);
    assert.match(text, /Cases: 2 of 2 passed/);
    assert.match(text, /- case-three/);
  });

  test('lists failed graders by name only, never prompts, explanations, evidence or error text', () => {
    const { text } = summarize([older], { version: '9.9.9', build: 'abc123' });
    assert.match(text, /case-one: 1 run\(s\) ended in an error; failed graders: b \(1\/2\)/);
    assert.doesNotMatch(text, /SECRET/);
  });

  test('writes the summary file the release commits', () => {
    const dir = fs.mkdtempSync(path.join(REPO, 'tests', '.tmp-evals-'));
    try {
      fs.writeFileSync(path.join(dir, 'aggregate-result.json'), JSON.stringify(older));
      const out = path.join(dir, 'summary.md');
      execFileSync(process.execPath, [path.join(REPO, 'scripts', 'summarize-evals.mjs'), dir, '--out', out, '--version', '9.9.9', '--build', 'abc123'], { stdio: 'pipe' });
      assert.match(fs.readFileSync(out, 'utf8'), /\| case-two \| 1 \| 100% \| 1\.00 \| 0% \| 1\.00 \| yes \|/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('plugin agent junis-run-reader', () => {
  const text = fs.readFileSync(path.join(REPO, 'agents', 'junis-run-reader.md'), 'utf8');
  const front = frontmatter(text);
  const tools = /^tools: (.+)$/m.exec(front)[1].split(',').map((tool) => tool.trim());

  test('has the frontmatter Claude Code reads, and no model pinned', () => {
    assert.match(front, /^name: junis-run-reader$/m);
    assert.match(front, /^description: .{40,}$/m);
    assert.doesNotMatch(front, /^model:/m);
  });

  test('gets read-only tools only', () => {
    const catalogue = JSON.parse(fs.readFileSync(path.join(REPO, 'tests', 'fixtures', 'tools-list.prod.json'), 'utf8')).result.tools;
    const kit = JSON.parse(fs.readFileSync(path.join(REPO, 'evals', 'mocks', 'junis', '_tools.json'), 'utf8')).tools;
    for (const tool of tools) {
      assert.match(tool, /^mcp__plugin_junis_junis__/, `${tool}: only the plugin's Junis tools`);
      const name = tool.replace('mcp__plugin_junis_junis__', '');
      const found = catalogue.find((item) => item.name === name) || kit.find((item) => item.name === name);
      assert.ok(found, `${name} exists`);
      assert.equal(found.annotations?.readOnlyHint, true, `${name} is read-only`);
    }
  });
});
