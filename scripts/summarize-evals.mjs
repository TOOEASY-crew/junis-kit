#!/usr/bin/env node
// Summarize `claude plugin eval` results into evals/history/<kit version>.md, the record a release keeps in git
// (evals/results/ is ignored). Usage:
//   node scripts/summarize-evals.mjs <results dir> [<results dir> ...] [--out <file>] [--stdout]
//                                    [--version <x.y.z>] [--build <fingerprint>]
// --version and --build record an older run under the version and build it ran with (default: kit.json and the
// scripts as they are now).
// Each dir holds an aggregate-result.json. Several dirs are merged: per case the run that started last wins, so a
// re-run of three failing cases updates those three only. The summary holds names, numbers and the names of failed
// graders. It never copies a prompt, a transcript, a judge's explanation or an error message: those can hold text
// from mocks or from the case, and the history is published with the repository.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kitBuild } from '../skills/junis/scripts/lib/build-id.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function readAggregate(dir) {
  const file = fs.statSync(dir).isDirectory() ? path.join(dir, 'aggregate-result.json') : dir;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(data.cases)) throw new Error(`${file}: no "cases" array; is this an aggregate-result.json?`);
  return data;
}

const pct = (value) => (typeof value === 'number' ? `${Math.round(value * 100)}%` : '–');
const num = (value, digits = 2) => (typeof value === 'number' ? value.toFixed(digits) : '–');
const cell = (text) => String(text).replace(/[|\n\r]/g, ' ');

// One case of one run, reduced to what the history may hold.
function reduceCase(entry, run) {
  const withRuns = entry.arms?.with || [];
  const failed = new Map();
  for (const result of withRuns) {
    for (const grader of result.graders || []) {
      if (grader.passed === false) failed.set(grader.name, (failed.get(grader.name) || 0) + 1);
    }
  }
  const aggregates = entry.aggregates || {};
  return {
    name: entry.name,
    startedAt: run.startedAt || '',
    claudeVersion: run.claudeVersion || 'unknown',
    runs: withRuns.length,
    passRate: aggregates.passRate,
    score: aggregates.score,
    passRateWithout: aggregates.passRateWithout,
    delta: aggregates.delta,
    // The tool counts a case as passed only when every run with the plugin passed.
    passed: aggregates.passRate === 1,
    errors: withRuns.filter((result) => result.error).length,
    failedGraders: [...failed].sort(([a], [b]) => a.localeCompare(b)).map(([name, count]) => `${name} (${count}/${withRuns.length})`),
    costUsd: withRuns.reduce((sum, result) => sum + (result.costUsd || 0) + (result.judgeCostUsd || 0), 0)
      + (entry.arms?.without || []).reduce((sum, result) => sum + (result.costUsd || 0) + (result.judgeCostUsd || 0), 0),
  };
}

export function summarize(aggregates, { version, build, caseNames = [] } = {}) {
  const latest = new Map();
  let partial = false;
  for (const run of aggregates) {
    partial ||= Boolean(run.partial);
    for (const entry of run.cases) {
      const reduced = reduceCase(entry, run);
      const known = latest.get(reduced.name);
      if (!known || reduced.startedAt >= known.startedAt) latest.set(reduced.name, reduced);
    }
  }
  const cases = [...latest.values()].sort((a, b) => a.name.localeCompare(b.name));
  const passed = cases.filter((entry) => entry.passed).length;
  const cost = cases.reduce((sum, entry) => sum + entry.costUsd, 0);
  const dates = cases.map((entry) => entry.startedAt).filter(Boolean).sort();
  const hosts = [...new Set(cases.map((entry) => entry.claudeVersion))].sort();
  const missing = caseNames.filter((name) => !latest.has(name)).sort();
  const meanScore = cases.length ? cases.reduce((sum, entry) => sum + (entry.score || 0), 0) / cases.length : 0;

  const lines = [
    `# Behaviour evals, junis-kit ${version}`,
    '',
    `- Runs: ${dates.length ? `${dates[0].slice(0, 10)} to ${dates.at(-1).slice(0, 10)}` : 'none'}${partial ? ' (one run was partial)' : ''}`,
    `- Kit: ${version}, scripts build \`${build}\``,
    `- Claude Code: ${hosts.join(', ') || 'unknown'}`,
    `- Cases: ${passed} of ${cases.length} passed every run with the plugin; mean score ${num(meanScore)}`,
    `- Cost: $${num(cost)} (agent and judge, both arms)`,
    '',
    '| Case | Runs | Pass rate | Score | Without plugin | Delta | Passed |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...cases.map((entry) => `| ${cell(entry.name)} | ${entry.runs} | ${pct(entry.passRate)} | ${num(entry.score)} | ${pct(entry.passRateWithout)} | ${num(entry.delta)} | ${entry.passed ? 'yes' : 'no'} |`),
  ];
  const failing = cases.filter((entry) => !entry.passed);
  if (failing.length) {
    lines.push('', '## Not passed', '');
    for (const entry of failing) {
      const why = [entry.errors ? `${entry.errors} run(s) ended in an error` : '', entry.failedGraders.length ? `failed graders: ${entry.failedGraders.join(', ')}` : ''].filter(Boolean).join('; ');
      lines.push(`- ${cell(entry.name)}: ${cell(why || 'no grader failed; see the local report')}`);
    }
  }
  if (missing.length) {
    lines.push('', '## Cases in the repository these runs did not cover', '', ...missing.map((name) => `- ${name}`));
  }
  lines.push('', 'Written by `scripts/summarize-evals.mjs`. Prompts, transcripts and judge explanations stay in the local', '`evals/results/` folder, which git ignores.', '');
  return { text: lines.join('\n'), cases, missing };
}

// The eval cases of the repository: folders under evals/ with a prompt.md.
export function evalCaseNames(evalsDir = path.join(REPO, 'evals')) {
  return fs.readdirSync(evalsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(evalsDir, entry.name, 'prompt.md')))
    .map((entry) => entry.name)
    .sort();
}

function main(argv) {
  const dirs = [];
  let out;
  let stdout = false;
  let version;
  let build;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out') out = argv[++i];
    else if (argv[i] === '--stdout') stdout = true;
    else if (argv[i] === '--version') version = argv[++i];
    else if (argv[i] === '--build') build = argv[++i];
    else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log('Usage: node scripts/summarize-evals.mjs <results dir> [...] [--out file] [--stdout] [--version x.y.z] [--build id]');
      return 0;
    } else dirs.push(argv[i]);
  }
  if (!dirs.length) {
    console.error('Give at least one results directory (evals/results/<timestamp>).');
    return 2;
  }
  version ||= JSON.parse(fs.readFileSync(path.join(REPO, 'kit.json'), 'utf8')).version;
  const { text, missing } = summarize(dirs.map(readAggregate), { version, build: build || kitBuild(), caseNames: evalCaseNames() });
  if (stdout) {
    process.stdout.write(text);
  } else {
    const file = out || path.join(REPO, 'evals', 'history', `${version}.md`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    console.log(`Wrote ${path.relative(process.cwd(), file)}`);
  }
  if (missing.length) console.error(`Cases these runs did not cover: ${missing.join(', ')}`);
  return 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
