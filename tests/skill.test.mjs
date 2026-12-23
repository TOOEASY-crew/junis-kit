// Structural checks on the skill and the packaging. They encode the authoring
// rules of the Agent Skills specification and of the agent clients, so a
// well-meant edit cannot quietly make the kit unloadable somewhere.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, test } from 'node:test';
import { REPO, SKILL_DIR } from './helpers/harness.mjs';
import { lintInstruction } from '../skills/junis/scripts/lib/lint.mjs';
import { KIT_TOOLS } from '../skills/junis/scripts/lib/bridge.mjs';

const skillText = fs.readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8');
const frontmatterText = /^---\n([\s\S]*?)\n---\n/.exec(skillText)[1];
const body = skillText.slice(skillText.indexOf('\n---\n', 4) + 5);
const references = fs.readdirSync(path.join(SKILL_DIR, 'references')).filter((name) => name.endsWith('.md'));

// A small reader for the frontmatter this skill uses: scalars, folded scalars
// and one level of mapping.
function readFrontmatter(text) {
  const out = {};
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const match = /^([A-Za-z_-]+):\s*(.*)$/.exec(lines[i]);
    if (!match) continue;
    const [, key, rest] = match;
    if (rest === '>-' || rest === '>' || rest === '|' || rest === '') {
      const block = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) block.push(lines[(i += 1)].trim());
      out[key] = rest === '' ? Object.fromEntries(block.map((line) => line.split(/:\s*/).map((part) => part.replace(/^"|"$/g, '')))) : block.join(' ');
    } else {
      out[key] = rest.replace(/^"|"$/g, '');
    }
  }
  return out;
}

const frontmatter = readFrontmatter(frontmatterText);

describe('SKILL.md frontmatter', () => {
  test('uses only fields every client accepts', () => {
    const allowed = ['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools'];
    for (const key of Object.keys(frontmatter)) assert.ok(allowed.includes(key), `${key} is not a portable field`);
  });

  test('name follows the specification and matches the folder', () => {
    assert.match(frontmatter.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(frontmatter.name.length <= 64);
    assert.equal(frontmatter.name, path.basename(SKILL_DIR));
    assert.doesNotMatch(frontmatter.name, /claude|anthropic/);
  });

  test('description is within limits and says when to use the skill', () => {
    assert.ok(frontmatter.description.length > 100);
    assert.ok(frontmatter.description.length <= 1024, `description has ${frontmatter.description.length} characters`);
    assert.match(frontmatter.description, /Use when/);
    assert.doesNotMatch(frontmatter.description, /<[a-z]/i, 'no markup in the description');
    assert.doesNotMatch(frontmatter.description, /\b(I|you) can\b/i, 'third person');
  });

  test('description names the words users actually say, in both languages', () => {
    for (const word of ['Junis', '주니스', '스쿼드', 'squad', 'agents']) assert.ok(frontmatter.description.includes(word), word);
  });

  test('the key use is in the first 200 characters, which survive truncation', () => {
    assert.match(frontmatter.description.slice(0, 200), /Junis/);
  });

  test('compatibility is within the limit', () => {
    assert.ok(frontmatter.compatibility.length <= 500);
  });
});

describe('SKILL.md body', () => {
  test('stays under 500 lines', () => {
    assert.ok(body.split('\n').length < 500, `${body.split('\n').length} lines`);
  });

  test('links every reference file, and every link resolves', () => {
    const linked = new Set([...body.matchAll(/\]\((references\/[a-z-]+\.md)\)/g)].map((match) => path.basename(match[1])));
    for (const file of references) assert.ok(linked.has(file), `${file} is not reachable from SKILL.md`);
    for (const file of linked) assert.ok(references.includes(file), `SKILL.md links ${file}, which does not exist`);
  });

  test('names only commands and tools that exist', () => {
    const help = execFileSync(process.execPath, [path.join(SKILL_DIR, 'scripts', 'junis.mjs'), '--help'], { encoding: 'utf8' });
    // Every backticked command in the Command column, with its leading plain
    // words ("session wait", "snapshot diff"), must appear in --help.
    const tableStart = body.indexOf('| Job | Tool | Command |');
    assert.ok(tableStart > 0, 'the Job/Tool/Command table exists');
    const table = body.slice(tableStart).split('\n\n')[0];
    const commandCells = table
      .split('\n')
      .slice(2)
      .map((line) => line.split('|')[3] || '')
      .flatMap((cell) => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1].trim()))
      .filter(Boolean);
    assert.ok(commandCells.length >= 8, 'commands were found in the table');
    for (const cell of commandCells) {
      const words = [];
      for (const word of cell.split(/\s+/)) {
        if (!/^[a-z][a-z-]*$/.test(word)) break;
        words.push(word);
      }
      const phrase = words.join(' ');
      assert.ok(phrase, `no command in "${cell}"`);
      assert.match(help, new RegExp(`(^|\\s|\\|)${phrase.replace(/[-]/g, '\\-')}(\\s|$)`, 'm'), `command "${phrase}" is not in --help`);
    }
    const tools = JSON.parse(fs.readFileSync(path.join(REPO, 'evals', 'mocks', 'junis', '_tools.json'), 'utf8')).tools.map((tool) => tool.name);
    const lazyOnly = ['junis_find_tools', 'junis_describe_tool', 'junis_read_tool', 'junis_call_tool'];
    for (const match of body.matchAll(/`(junis_[a-z_]+)`/g)) assert.ok(tools.includes(match[1]) || lazyOnly.includes(match[1]), `${match[1]} is not a tool`);
  });
});

describe('reference files', () => {
  test('each is linked one level deep and does not chain to a missing file', () => {
    for (const file of references) {
      const text = fs.readFileSync(path.join(SKILL_DIR, 'references', file), 'utf8');
      for (const match of text.matchAll(/\]\(([a-z-]+\.md)\)/g)) {
        assert.ok(references.includes(match[1]), `${file} links ${match[1]}, which does not exist`);
      }
      assert.doesNotMatch(text, /\]\(references\//, `${file} must link siblings without a folder prefix`);
    }
  });

  test('files longer than 100 lines start with a table of contents', () => {
    for (const file of references) {
      const text = fs.readFileSync(path.join(SKILL_DIR, 'references', file), 'utf8');
      if (text.split('\n').length > 100) assert.match(text.slice(0, 1500), /## Contents/, `${file} needs a contents section`);
    }
  });

  test('each opens by saying when to read it', () => {
    for (const file of references) {
      const opening = fs.readFileSync(path.join(SKILL_DIR, 'references', file), 'utf8').split('\n').slice(0, 8).join(' ');
      assert.match(opening, /Read this|Find the/, `${file} does not say when to read it`);
    }
  });

  test('platform tools they name exist in the live catalogue', () => {
    const catalogue = new Set(JSON.parse(fs.readFileSync(path.join(REPO, 'tests', 'fixtures', 'tools-list.prod.json'), 'utf8')).result.tools.map((tool) => tool.name));
    const kitTools = new Set(JSON.parse(fs.readFileSync(path.join(REPO, 'evals', 'mocks', 'junis', '_tools.json'), 'utf8')).tools.map((tool) => tool.name));
    // Words that look like platform tools but are tools of agents inside Junis,
    // batch action names, or names the text says do not exist.
    const notPlatformTools = new Set([
      'list_custom_apis', 'list_processes', 'list_device_mcp_tools', 'update_orchestrator', 'update_user_memory',
      'update_soul', 'update_identity', 'delete_thread', 'get_products', 'create_pull_request', 'link_mcp', 'link_composio', 'link_device',
      'retry_after', 'retry_later', 'add_objective',
      // The orchestrator's own-schedule tools (2026-11-12): tools of agents inside Junis, not in the MCP catalogue.
      'list_my_schedules', 'create_my_schedule', 'update_my_schedule', 'delete_my_schedule',
      // Conversation notes (2026-11-20): an agent tool inside Junis, attached by an admin; not in the MCP catalogue.
      'send_to_conversation',
      // Room tools (2026-11-23): tools of a user's own assistant inside Junis, attached by an admin; not in the MCP catalogue.
      'list_my_rooms',
      // A field of a squad apply's receipt (2026-11-22), not a tool; it only shares the apply_ prefix.
      'apply_id',
    ]);
    // actions_* and knowledge_* were never checked against the catalogue before (2026-11-09 review); search_* stays out because
    // the built-in agent tools (search_mcp_tool, search_rag_documents, search_conversations) share that prefix
    const prefix = /^(list|get|create|update|delete|patch|link|unlink|toggle|assign|unassign|import|add|remove|reorder|switch|clone|apply|send|retry|write|manage|actions|knowledge)_/;
    for (const file of [...references.map((name) => path.join('references', name)), 'SKILL.md']) {
      const text = fs.readFileSync(path.join(SKILL_DIR, file), 'utf8');
      for (const match of text.matchAll(/`([a-z]+_[a-z_]+)(?:\([^`]*\))?`/g)) {
        const name = match[1];
        if (!prefix.test(name) || notPlatformTools.has(name)) continue;
        assert.ok(catalogue.has(name) || kitTools.has(name), `${file} names ${name}, which is not a platform tool`);
      }
    }
  });

  test('links to the web app use pages that exist', () => {
    // Pages of the Junis web app.
    const pages = new Set([
      'admin', 'admin/api-keys', 'admin/audit', 'admin/dashboard', 'admin/schedules', 'auth/api-key', 'auth/device', 'chat',
      'connect', 'content', 'embed', 'login', 'memory', 'memory/edit', 'onboarding', 'privacy', 'publish', 'quick-actions',
      'refund', 'settings/api-keys', 'settings/organization', 'shared', 'showcase', 'slack', 'slack/success', 'subscription',
      'team', 'team/actions', 'team/agent-proposals', 'team/agent-versions', 'team/audit', 'team/board', 'team/compliance', 'team/content', 'team/devices',
      'team/integrations', 'team/knowledge', 'team/knowledge/graph', 'team/mcp-skills', 'team/members', 'team/orchestration',
      'team/organizations', 'team/public', 'team/published', 'team/rag-knowledge', 'team/security-incidents', 'team/simulations', 'team/skills',
      'team/soul', 'team/task-planning', 'team/tools-guide', 'team/wiki', 'terms', 'usage',
    ]);
    for (const file of [...references.map((name) => path.join('references', name)), 'SKILL.md']) {
      const text = fs.readFileSync(path.join(SKILL_DIR, file), 'utf8');
      for (const match of text.matchAll(/https:\/\/junis\.ai\/([a-z][a-z0-9/-]*)/g)) {
        const route = match[1].replace(/\/+$/, '');
        // Dynamic pages (/chat/<id>, /embed/<slug>, /team/public/<slug>) match by their prefix.
        const ok = pages.has(route) || [...pages].some((page) => route.startsWith(`${page}/`) && ['chat', 'embed', 'team/public', 'content', 'shared', 'publish', 'connect'].includes(page));
        assert.ok(ok, `${file} links /${route}, which is not a page of the web app`);
      }
      assert.doesNotMatch(text, /\?org=<slug>/, `${file} relies on ?org=, which no page reads`);
    }
  });

  test('instruction examples pass the brace check they teach', () => {
    for (const file of references) {
      const text = fs.readFileSync(path.join(SKILL_DIR, 'references', file), 'utf8');
      for (const block of text.matchAll(/```\n([\s\S]*?)```/g)) {
        const sample = block[1];
        if (!/<identity>|<input>|<rules>|^You are/m.test(sample)) continue;
        const result = lintInstruction(sample, { allowedKeys: [] });
        const errors = result.findings.filter((finding) => finding.level === 'error');
        assert.deepEqual(errors, [], `${file}: an example instruction would break an agent`);
      }
    }
  });
});

// The recorded hosted catalogue is rewritten only by scripts/sync-tools-fixture.mjs from the hosted MCP server's
// tools/list snapshot; the script records the fixture's SHA-256 next to it. A hand edit of the fixture fails here.
describe('the recorded hosted catalogue comes from the sync script', () => {
  const fixturePath = path.join(REPO, 'tests', 'fixtures', 'tools-list.prod.json');
  const sourcePath = path.join(REPO, 'tests', 'fixtures', 'tools-list.source.json');

  test('the fixture is the one the script wrote', () => {
    const source = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
    const bytes = fs.readFileSync(fixturePath);
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), source.fixture_sha256,
      'tests/fixtures/tools-list.prod.json was changed by hand; rewrite it with `npm run fixture -- <snapshot path>`');
    assert.equal(JSON.parse(bytes.toString('utf8')).result.tools.length, source.tool_count);
    assert.match(source.source_sha256, /^[0-9a-f]{64}$/);
  });

  test('the script rebuilds the same bytes from a snapshot, and --check tells a different snapshot apart', async () => {
    const { buildFromSnapshot } = await import('../scripts/sync-tools-fixture.mjs');
    const tools = JSON.parse(fs.readFileSync(fixturePath, 'utf8')).result.tools;
    const snapshot = Buffer.from(JSON.stringify({ snapshot: 1, tools }, null, 1));
    const first = buildFromSnapshot(snapshot);
    assert.equal(first.fixture, fs.readFileSync(fixturePath, 'utf8'), 'the written form is fixed: one line, snapshot order');
    assert.equal(buildFromSnapshot(snapshot).source, first.source, 'same snapshot, same record');
    assert.equal(first.fixture.endsWith('\n'), false);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'junis-fixture-'));
    try {
      const changed = path.join(dir, 'snapshot.json');
      fs.writeFileSync(changed, JSON.stringify({ snapshot: 1, tools: tools.slice(1) }));
      const run = (file) => {
        try {
          execFileSync(process.execPath, [path.join(REPO, 'scripts', 'sync-tools-fixture.mjs'), '--check', file], { stdio: 'pipe' });
          return 0;
        } catch (err) {
          return err.status;
        }
      };
      assert.equal(run(changed), 1, 'a snapshot with one tool fewer is a difference');
      assert.throws(() => buildFromSnapshot(Buffer.from('{"tools": []}')), /no "tools"/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

// Numbers the documents state about the kit and the hosted catalogue. Each is computed here from its source of
// truth, so a refreshed catalogue fixture, a new kit tool or a new reference file fails this test until every
// document says the new number. Write the number as digits in the exact phrases below: a spelled-out or rounded
// number ("about 200", "twenty") is what went stale before (2026-11-29).
describe('documents state the numbers their sources of truth give', () => {
  const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf8');
  const kb = (value) => Math.round(Buffer.byteLength(JSON.stringify(value)) / 1024);
  const hostedCatalogue = JSON.parse(read(path.join('tests', 'fixtures', 'tools-list.prod.json'))).result.tools;
  // What a lazy-mode client is sent: the kit tools without the bridge's own `modes` field.
  const lazyTools = KIT_TOOLS.filter((tool) => tool.modes.includes('lazy')).map(({ modes, ...tool }) => tool);
  const facts = {
    hosted: hostedCatalogue.length,
    hostedKb: kb(hostedCatalogue),
    lazy: lazyTools.length,
    lazyKb: kb(lazyTools),
    references: references.length,
    // The hosted guide is not in this repository, so its size cannot be computed here. It was measured from the
    // hosted server's source (the guide text, in characters, rounded to thousands) on 2026-12-23: 165,804 (phone number tools, 535 tools).
    // Earlier: 163,824 on 2026-12-15 (530 tools).
    // Measure it again whenever the catalogue fixture is refreshed; this constant keeps every document on one figure.
    guideK: 166,
  };
  const DOCUMENTS = ['README.md', 'README.ko.md', 'AGENTS.md', 'GEMINI.md', 'SECURITY.md', 'docs/ARCHITECTURE.md', 'docs/METHODOLOGY.md', 'docs/CAPABILITIES.md'];

  test('the sources of truth are readable', () => {
    assert.ok(facts.hosted > 100, 'the catalogue fixture has the hosted tools');
    assert.ok(facts.lazy >= 8, 'the kit tools of lazy mode were found');
    assert.ok(facts.references >= 10, 'the reference files were found');
  });

  test('each document says the current number, in the phrase this test reads', () => {
    const expected = {
      'README.md': [`${facts.references} reference files`, `(${facts.hosted} tools)`, `${facts.lazy} kit tools`],
      'README.ko.md': [`참조 문서 ${facts.references}개`, `(도구 ${facts.hosted}개)`, `키트 도구 ${facts.lazy}개`],
      'AGENTS.md': [`${facts.references} reference files`],
      'docs/METHODOLOGY.md': [
        `~${facts.hostedKb} KB tool JSON (${facts.hosted} tools)`,
        `lazy mode: ~${facts.lazyKb} KB`,
        `a table to ${facts.references} references`,
        `(${facts.guideK} K-char guide on demand)`,
        `a ${facts.guideK} K-character guide`,
      ],
      'docs/ARCHITECTURE.md': [
        `~${facts.hostedKb} KB of tool JSON per session (${facts.hosted} tools in \`tests/fixtures/tools-list.prod.json\`)`,
        `its ${facts.guideK} K-character guide`,
        `Lazy: ${facts.lazy} kit tools`,
        `${facts.lazy} tools cost ~${facts.lazyKb} KB against ~${facts.hostedKb} KB for the ${facts.hosted}-tool hosted catalogue`,
      ],
    };
    for (const [file, phrases] of Object.entries(expected)) {
      const text = read(file);
      for (const phrase of phrases) assert.ok(text.includes(phrase), `${file} should say "${phrase}"`);
    }
  });

  test('no document states a different number for the same fact', () => {
    // [what is counted, the number that is true, how a document would state it]
    const shapes = [
      ['reference files', facts.references, /(\d+) reference files/g],
      ['reference files', facts.references, /a table to (\d+) references/g],
      ['reference files', facts.references, /참조 문서 (\d+)개/g],
      ['kit tools', facts.lazy, /(\d+) kit tools/g],
      ['kit tools', facts.lazy, /키트 도구 (\d+)개/g],
      ['kit tools', facts.lazy, /(\d+) tools cost/g],
      ['hosted tools', facts.hosted, /\((?:about |약 )?(\d+) tools\b/g],
      ['hosted tools', facts.hosted, /(\d+)-tool hosted catalogue/g],
      ['hosted tools', facts.hosted, /(?<!키트 )도구 (?:약 )?(\d+)개/g],
      ['hosted catalogue KB', facts.hostedKb, /~(\d+) KB (?:of )?tool JSON/g],
      ['hosted catalogue KB', facts.hostedKb, /against ~(\d+) KB/g],
      ['lazy tool list KB', facts.lazyKb, /tools cost ~(\d+) KB/g],
      ['lazy tool list KB', facts.lazyKb, /lazy mode: ~(\d+) KB/g],
      ['hosted guide, thousand characters', facts.guideK, /(\d+) K-char(?:acter)? guide/g],
    ];
    // A count written as a word is not read by the shapes above, so it would go stale unnoticed.
    const worded = /\b(?:ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)(?:-[a-z]+)? (?:reference files|references\b|kit tools|tools cost|hosted tools)/i;
    for (const file of DOCUMENTS) {
      const text = read(file);
      for (const [what, truth, shape] of shapes) {
        for (const match of text.matchAll(shape)) {
          assert.equal(Number(match[1]), truth, `${file} says "${match[0]}", but the ${what} count is ${truth}`);
        }
      }
      const word = worded.exec(text);
      assert.equal(word, null, `${file}: write the count in "${word?.[0]}" as digits so this test can check it`);
    }
  });

  test('the documents that list the kit tools name every one', () => {
    for (const file of ['GEMINI.md', 'docs/ARCHITECTURE.md']) {
      const text = read(file);
      for (const tool of KIT_TOOLS) assert.ok(text.includes(tool.name), `${file} does not name the kit tool ${tool.name}`);
    }
  });
});

describe('repository hygiene', () => {
  const tracked = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (['.git', 'node_modules', 'results', 'research'].includes(entry.name)) return [];
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? tracked(full) : [full];
  });

  test('no credential is present in any file', () => {
    for (const file of tracked(REPO)) {
      if (/\.(png|jpg|zip|ico)$/.test(file)) continue;
      const text = fs.readFileSync(file, 'utf8');
      const hit = /jns_(user|live)_[A-Za-z0-9_-]{24,}/.exec(text);
      // Test fixtures use an obviously fake key.
      if (hit && !hit[0].includes('testkey')) assert.fail(`${path.relative(REPO, file)} contains what looks like a real key`);
      assert.doesNotMatch(text, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, path.relative(REPO, file));
    }
  });

  test('the skill folder has no symlinks and no top-level bin folder exists', () => {
    for (const file of tracked(SKILL_DIR)) assert.ok(!fs.lstatSync(file).isSymbolicLink(), file);
    assert.equal(fs.existsSync(path.join(REPO, 'bin')), false, 'a bin folder blocks installation in Claude apps');
  });

  test('the scripts have no dependency outside Node itself', () => {
    for (const file of tracked(path.join(SKILL_DIR, 'scripts'))) {
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(/from '([^']+)'/g)) {
        assert.ok(match[1].startsWith('node:') || match[1].startsWith('./') || match[1].startsWith('../'), `${path.basename(file)} imports ${match[1]}`);
      }
    }
  });

  test('every manifest is generated from kit.json and in sync', () => {
    const output = execFileSync(process.execPath, [path.join(REPO, 'scripts', 'build-manifests.mjs'), '--check'], { encoding: 'utf8' });
    assert.match(output, /in sync/);
  });

  test('the Claude Code plugin carries no version, so each pushed commit is an update', () => {
    // Claude Code skips `plugin update` while the manifest version string is unchanged; without one it
    // uses the commit SHA (code.claude.com/docs/en/plugins/loading, "Versions and updates").
    const claude = JSON.parse(fs.readFileSync(path.join(REPO, '.claude-plugin', 'plugin.json'), 'utf8'));
    assert.equal('version' in claude, false);
    const market = JSON.parse(fs.readFileSync(path.join(REPO, '.claude-plugin', 'marketplace.json'), 'utf8'));
    assert.equal(market.plugins.some((entry) => 'version' in entry), false);
    const kit = JSON.parse(fs.readFileSync(path.join(REPO, 'kit.json'), 'utf8'));
    assert.equal(JSON.parse(fs.readFileSync(path.join(REPO, 'gemini-extension.json'), 'utf8')).version, kit.version);
  });

  test('--set-version changes every version in one step', () => {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'junis-kit-version-'));
    try {
      for (const entry of ['kit.json', 'package.json', 'LICENSE', 'NOTICE', 'scripts', 'skills']) fs.cpSync(path.join(REPO, entry), path.join(copy, entry), { recursive: true });
      const build = path.join(copy, 'scripts', 'build-manifests.mjs');
      assert.throws(() => execFileSync(process.execPath, [build, '--set-version', 'v1'], { stdio: 'pipe' }));
      execFileSync(process.execPath, [build, '--set-version', '1.2.3'], { stdio: 'pipe' });
      assert.match(execFileSync(process.execPath, [build, '--check'], { encoding: 'utf8' }), /in sync/);
      assert.equal(JSON.parse(fs.readFileSync(path.join(copy, 'kit.json'), 'utf8')).version, '1.2.3');
      assert.equal(JSON.parse(fs.readFileSync(path.join(copy, 'package.json'), 'utf8')).version, '1.2.3');
      assert.match(fs.readFileSync(path.join(copy, 'skills', 'junis', 'SKILL.md'), 'utf8'), /version: "1\.2\.3"/);
      assert.match(fs.readFileSync(path.join(copy, 'skills', 'junis', 'scripts', 'lib', 'config.mjs'), 'utf8'), /KIT_VERSION = '1\.2\.3'/);
      assert.equal(JSON.parse(fs.readFileSync(path.join(copy, 'gemini-extension.json'), 'utf8')).version, '1.2.3');
    } finally {
      fs.rmSync(copy, { recursive: true, force: true });
    }
  });

  test('--set-version changes nothing when it cannot change everything', () => {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'junis-kit-version-'));
    try {
      for (const entry of ['kit.json', 'package.json', 'LICENSE', 'NOTICE', 'scripts', 'skills']) fs.cpSync(path.join(REPO, entry), path.join(copy, entry), { recursive: true });
      const build = path.join(copy, 'scripts', 'build-manifests.mjs');
      const kitVersion = () => JSON.parse(fs.readFileSync(path.join(copy, 'kit.json'), 'utf8')).version;
      const before = kitVersion();
      for (const bad of [['01.2.3'], ['1.2.3', '--check']]) {
        assert.throws(() => execFileSync(process.execPath, [build, '--set-version', ...bad], { stdio: 'pipe' }), bad.join(' '));
        assert.equal(kitVersion(), before, bad.join(' '));
      }
      const skill = path.join(copy, 'skills', 'junis', 'SKILL.md');
      if (process.getuid?.() !== 0) {
        // a read-only file is found before anything is written (root can write it anyway)
        fs.chmodSync(skill, 0o444);
        assert.throws(() => execFileSync(process.execPath, [build, '--set-version', '2.0.0'], { stdio: 'pipe' }), 'read-only');
        assert.equal(kitVersion(), before, 'read-only');
        fs.chmodSync(skill, 0o644);
      }
      fs.writeFileSync(skill, fs.readFileSync(skill, 'utf8').replace(/\n  version: "[^"]+"/, ''));
      assert.throws(() => execFileSync(process.execPath, [build, '--set-version', '2.0.0'], { stdio: 'pipe' }));
      assert.equal(kitVersion(), before);
      assert.equal(JSON.parse(fs.readFileSync(path.join(copy, 'package.json'), 'utf8')).version, before);
    } finally {
      fs.rmSync(copy, { recursive: true, force: true });
    }
  });

  test('plugin hook asks before destructive calls and stays silent otherwise', () => {
    const hook = path.join(REPO, 'hooks', 'confirm-destructive.mjs');
    const run = (name, input) => execFileSync(process.execPath, [hook], { input: JSON.stringify({ tool_name: `mcp__plugin_junis_junis__${name}`, tool_input: input }), encoding: 'utf8' });
    assert.equal(run('list_agents', {}), '');
    assert.equal(run('create_agent', { name: 'x' }), '');
    assert.equal(run('patch_agent_instruction', { old_string: 'a', new_string: 'b' }), '');
    assert.equal(run('update_agent', { agent_id: 'x', model: 'm' }), '');
    for (const [name, input] of [
      ['delete_agent', { agent_id: 'x' }],
      ['delete_datastore', { datastore_id: 'x', force: true }],
      ['remove_sub_agent', {}],
      ['update_agent', { agent_id: 'x', instruction: 'whole new text' }],
      ['update_soul_content', { file_key: 'soul.md', content: 'x' }],
      ['restore_soul_version', { file_key: 'soul.md', version: 2 }],
      ['knowledge_changes_webhook_set', { url: 'https://hooks.example/junis', secret_name: 'HOOK_SECRET' }],
      ['junis_call_tool', { name: 'delete_session', arguments: {} }],
      ['junis_api', { method: 'DELETE', path: '/brain/sources/1' }],
      ['apply_team_changes', { changes: [{ action: 'delete_agent', agent_id: 'x' }] }],
    ]) {
      assert.equal(JSON.parse(run(name, input)).hookSpecificOutput.permissionDecision, 'ask', name);
    }
    assert.equal(execFileSync(process.execPath, [hook], { input: 'not json', encoding: 'utf8' }), '', 'fails open');
  });
});

// `assets/data-platform/SKILL.md` is a copy of app/domains/skills/skill_bundle/data-platform/SKILL.md in the Junis
// repository. The same hash is pinned there (app/tests/unit/test_data_platform_mcp_guide_2026_12_10.py). To update:
// copy the file from the Junis repository unchanged and put the new SHA-256 below.
describe('the data-platform skill matches the platform', () => {
  const DATA_PLATFORM_SKILL_SHA256 = 'a5b3dacb40da70d0296610ae2b310251370bb0345ce9d1fe882f6cc5784a7d3f';
  const DIR = path.join(SKILL_DIR, 'assets', 'data-platform');

  test('the folder holds SKILL.md only, unchanged', () => {
    assert.deepEqual(fs.readdirSync(DIR), ['SKILL.md']);
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(DIR, 'SKILL.md'))).digest('hex'), DATA_PLATFORM_SKILL_SHA256);
  });

  test('connections.md says how to import it', () => {
    const text = fs.readFileSync(path.join(SKILL_DIR, 'references', 'connections.md'), 'utf8');
    assert.ok(text.includes('assets/data-platform/'));
    assert.ok(text.includes('import_skill_from_upload'));
  });
});

// The `window.junis` instruction text and the `space-builder` bundle are copies of files in the Junis repository
// (app/docs/HTML_PREVIEW_PUBLISH_RUNTIME.md section 7 and app/domains/spaces/skill_bundle/space-builder/). The same
// hash is pinned there (app/tests/unit/test_space_builder_skill_2026_11_19.py) and in junis-magic, so an edit in
// one place fails here until all copies match. To update: copy the files from the Junis repository unchanged and
// put the new SHA-256 values below.
describe('window.junis text and the space-builder bundle match the platform', () => {
  const WINDOW_JUNIS_TEXT_SHA256 = '6e0256e2e0a33b765b2d1818058b23c98202f28d2b6dc6fd568dbb7dd006197a';
  const BUNDLE_SHA256 = {
    'SKILL.md': '4a806803042d91d005d78b8a316bc0858f65aedde4c5e271402c9031382f7a16',
    'references/3d-assets.md': '3c911a1d7a7ad5cff4a362e6142b06e69b15a90c6a76cce18f3630d906388ac0',
    'references/data-and-devices.md': 'a9ac8f803f1feef9d3e6ea4aa05af8fa35f02d77a0819ae6e7b8d70a6cdecb88',
    'references/in-browser-sql.md': '8d6b3fe176859e043771a0b83c7f78dd2e09d63d1eb9c8e9d4b62bcfe8db29be',
    'references/window-junis.md': 'a6dab19406e57555f5f82fa69d51e834534414f990c7f58ed115d6152742c235',
    'skeletons/canvas2d-2.txt': '0efb3826936468447c19a7787230e71963bd00407a66d8f6cabcfb33b9019edb',
    'skeletons/three-2.txt': '1bd358a13c62557ebc48de5145bbfecc566710fd1551a3ce1e78eeb698c6d1a2',
  };
  const BUNDLE = path.join(SKILL_DIR, 'assets', 'space-builder');
  const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
  const HEAD = 'Saving and leaderboards on published pages';
  // From "```text\n" plus the heading line to the next "\n```".
  const canonicalText = (text) => {
    const start = text.indexOf('```text\n' + HEAD);
    assert.ok(start >= 0, 'the window.junis text block is missing');
    const end = text.indexOf('\n```', start + 8);
    return text.slice(start + 8, end);
  };

  test('publishing.md carries the platform text unchanged', () => {
    const text = canonicalText(fs.readFileSync(path.join(SKILL_DIR, 'references', 'publishing.md'), 'utf8'));
    assert.ok(text.split('\n').at(-1).startsWith('17. '));
    assert.equal(sha256(text), WINDOW_JUNIS_TEXT_SHA256);
  });

  test('the bundle is exactly the five platform files', () => {
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else files.push(path.relative(BUNDLE, full).split(path.sep).join('/'));
      }
    };
    walk(BUNDLE);
    assert.deepEqual(files.sort(), Object.keys(BUNDLE_SHA256).sort());
    for (const [name, hash] of Object.entries(BUNDLE_SHA256)) assert.equal(sha256(fs.readFileSync(path.join(BUNDLE, name))), hash, name);
  });

  test('the bundle reference holds the same text as publishing.md', () => {
    const text = canonicalText(fs.readFileSync(path.join(BUNDLE, 'references', 'window-junis.md'), 'utf8'));
    assert.equal(sha256(text), WINDOW_JUNIS_TEXT_SHA256);
  });
});

