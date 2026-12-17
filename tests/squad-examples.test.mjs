// The squad examples (examples/<name>/squad.json) are what people copy into a real organization, so they are held to
// the platform's document rules without a live organization: the junis.squad/v1 shape, names that resolve, the brace
// check of every instruction, tool names the platform documents, the files AGENTS.md "Examples" requires, and no
// secret, id or customer name. A live run is the owner's step (RUNSHEET.md); VERIFIED.md must say whether it happened.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { REPO, SKILL_DIR } from './helpers/harness.mjs';
import { KNOWN_STATE_KEYS, lintInstruction } from '../skills/junis/scripts/lib/lint.mjs';
import { KIT_TOOLS } from '../skills/junis/scripts/lib/bridge.mjs';

const EXAMPLES = path.join(REPO, 'examples');
const squads = fs.readdirSync(EXAMPLES).filter((name) => fs.existsSync(path.join(EXAMPLES, name, 'squad.json')));

// The document rules of the platform's squad file (junis.squad/v1): the fields an agent may carry.
const MANAGED_FIELDS = [
  'agent_type', 'description', 'model', 'instruction', 'temperature', 'max_output_tokens', 'reasoning_effort',
  'output_key', 'include_contents', 'tools', 'rag_tools', 'web_search_enabled', 'vision_enabled', 'streaming_enabled',
  'is_tool_agent', 'max_iterations', 'max_llm_calls', 'output_schema', 'verify_enabled', 'is_active',
  'transform_config', 'map_config', 'claude_org_billing', 'exit_policy', 'run_if',
];
const AGENT_KEYS = new Set([...MANAGED_FIELDS, 'sub_agents', 'mcp', 'composio', 'actions', 'name']);
const AGENT_TYPES = new Set(['LLM_AGENT', 'SEQUENTIAL_AGENT', 'PARALLEL_AGENT', 'LOOP_AGENT', 'RAG_AGENT']);
const CONTAINERS = new Set(['SEQUENTIAL_AGENT', 'PARALLEL_AGENT', 'LOOP_AGENT']);
const REQUIRED_FILES = ['README.md', 'squad.json', 'PROMPT.md', 'VERIFIED.md', 'RUNSHEET.md'];
const SCHEDULE_TYPES = new Set(['once', 'daily', 'weekly', 'monthly', 'every_minutes', 'every_hours']);
const SCHEDULE_METADATA = new Set(['target_agent_id', 'required_tools', 'contract', 'precondition', 'alert_webhook']);

// Agent tools are the names the skill documents for agents (references/agent-tools.md), plus the group token.
const agentToolsText = fs.readFileSync(path.join(SKILL_DIR, 'references', 'agent-tools.md'), 'utf8');
const AGENT_TOOLS = new Set(['sandbox', ...[...agentToolsText.matchAll(/`([a-z][a-z0-9_]*)(?:\(|`)/g)].map((m) => m[1])]);
const catalogue = new Set(JSON.parse(fs.readFileSync(path.join(REPO, 'tests', 'fixtures', 'tools-list.prod.json'), 'utf8')).result.tools.map((tool) => tool.name));
const kitTools = new Set(KIT_TOOLS.map((tool) => tool.name));

const read = (name, rel) => fs.readFileSync(path.join(EXAMPLES, name, rel), 'utf8');
const doc = (name) => JSON.parse(read(name, 'squad.json'));
const filesOf = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const full = path.join(dir, entry.name);
  return entry.isDirectory() ? filesOf(full) : [full];
});

test('there are seven squad examples', () => {
  assert.deepEqual(squads.sort(), ['daily-brief', 'data-analyst', 'generate-and-review', 'inbound-bridge', 'knowledge-wiki', 'long-running-builder', 'support-desk']);
});

for (const name of squads) {
  describe(`examples/${name}`, () => {
    const squad = doc(name);
    const byName = new Map(squad.agents.map((agent) => [agent.name, agent]));
    const outputKeys = squad.agents.map((agent) => agent.output_key).filter(Boolean);

    test('has the junis.squad/v1 shape the platform accepts', () => {
      assert.equal(squad.apiVersion, 'junis.squad/v1');
      assert.ok(Array.isArray(squad.agents) && squad.agents.length > 0 && squad.agents.length <= 60);
      assert.equal(byName.size, squad.agents.length, 'agent names are unique');
      assert.ok(byName.has(squad.root), 'root is an agent of the document');
      for (const agent of squad.agents) {
        assert.match(agent.name, /^[A-Za-z][A-Za-z0-9_]*$/, `${agent.name}: letters, digits and underscores`);
        assert.ok(AGENT_TYPES.has(agent.agent_type), `${agent.name}: agent_type ${agent.agent_type}`);
        const unknown = Object.keys(agent).filter((key) => !AGENT_KEYS.has(key));
        assert.deepEqual(unknown, [], `${agent.name}: unknown fields`);
        assert.ok(agent.description, `${agent.name}: a description (routing reads it)`);
        for (const child of agent.sub_agents || []) assert.ok(byName.has(child), `${agent.name}: sub-agent ${child} is in the document`);
        if (CONTAINERS.has(agent.agent_type)) {
          assert.ok((agent.sub_agents || []).length > 0, `${agent.name}: a container needs children`);
          assert.equal(agent.instruction, undefined, `${agent.name}: a container has no instruction`);
        } else {
          assert.ok(typeof agent.instruction === 'string' && agent.instruction.length > 0, `${agent.name}: an instruction`);
        }
      }
    });

    test('every agent is reached from the root exactly once, at most ten levels deep', () => {
      const seen = new Map();
      const tools = squad.agents.flatMap((agent) => (agent.tools || []).filter((tool) => tool.startsWith('agent_tool:')).map((tool) => tool.slice(11)));
      const walk = (agentName, depth) => {
        assert.ok(depth <= 10, `${agentName}: deeper than ten levels`);
        assert.ok(!seen.has(agentName), `${agentName} is reached twice`);
        seen.set(agentName, depth);
        for (const child of byName.get(agentName).sub_agents || []) walk(child, depth + 1);
      };
      walk(squad.root, 1);
      for (const agent of squad.agents) {
        if (seen.has(agent.name)) continue;
        assert.ok(tools.includes(agent.name) && agent.is_tool_agent, `${agent.name} is neither under the root nor an agent tool`);
      }
    });

    test('containers, loops, For each steps and agent tools follow the platform rules', () => {
      for (const agent of squad.agents) {
        if (agent.agent_type === 'RAG_AGENT') {
          assert.equal((agent.rag_tools || []).length, 1, `${agent.name}: exactly one rag_<datastore_id>`);
          assert.ok(agent.is_tool_agent, `${agent.name}: a RAG agent is used as a tool, never as a sub-agent`);
          assert.ok(!(agent.tools || []).includes('search_rag_documents'), `${agent.name}: search_rag_documents replaces the real retrieval`);
        }
        if (agent.agent_type === 'LOOP_AGENT') {
          assert.ok(Number.isInteger(agent.max_iterations) && agent.max_iterations > 0, `${agent.name}: max_iterations`);
          const last = byName.get(agent.sub_agents.at(-1));
          assert.ok((last.tools || []).includes('exit_loop'), `${agent.name}: the last child has exit_loop`);
          for (const child of agent.sub_agents) assert.equal(byName.get(child).include_contents, 'none', `${child}: a loop child uses include_contents none`);
        }
        if (agent.map_config) {
          assert.equal(agent.agent_type, 'PARALLEL_AGENT', `${agent.name}: map_config is for PARALLEL_AGENT`);
          assert.equal(agent.sub_agents.length, 1, `${agent.name}: For each runs exactly one child`);
          const child = byName.get(agent.sub_agents[0]);
          assert.ok(['LLM_AGENT', 'RAG_AGENT'].includes(child.agent_type) && !(child.sub_agents || []).length, `${agent.name}: the child is one LLM or RAG agent without sub-agents`);
          assert.ok(outputKeys.includes(agent.map_config.input_key), `${agent.name}: input_key is written by an agent of the document`);
          const { max_items: maxItems = 20, concurrency = 5 } = agent.map_config;
          assert.ok(maxItems >= 1 && maxItems <= 100 && concurrency >= 1 && concurrency <= 10, `${agent.name}: max_items 1-100, concurrency 1-10`);
        }
        for (const tool of agent.tools || []) {
          if (!tool.startsWith('agent_tool:')) continue;
          const target = byName.get(tool.slice(11));
          assert.ok(target && target.is_tool_agent, `${agent.name}: ${tool} names an agent of the document with is_tool_agent`);
        }
      }
    });

    test('every instruction passes the brace check with this document\'s keys', () => {
      for (const agent of squad.agents) {
        if (!agent.instruction) continue;
        const result = lintInstruction(agent.instruction, { allowedKeys: outputKeys });
        assert.deepEqual(result.findings.filter((finding) => finding.level === 'error'), [], `${agent.name}`);
        for (const match of agent.instruction.matchAll(/\{([\p{L}_][\p{L}\p{N}_]*)\?\}/gu)) {
          assert.ok(outputKeys.includes(match[1]) || KNOWN_STATE_KEYS.has(match[1]), `${agent.name}: {${match[1]}?} is written by no agent here`);
        }
      }
    });

    test('names only tools the platform documents for agents', () => {
      for (const agent of squad.agents) {
        for (const tool of agent.tools || []) {
          if (tool.startsWith('agent_tool:')) continue;
          assert.ok(AGENT_TOOLS.has(tool), `${agent.name}: ${tool} is not a documented agent tool`);
        }
      }
      // Platform tools named in the instructions to people (README, RUNSHEET) exist in the hosted catalogue.
      const prefix = /^(list|get|create|update|delete|patch|link|unlink|toggle|assign|unassign|import|add|remove|reorder|switch|clone|apply|send|retry|write|manage|actions|knowledge|squad)_/;
      for (const rel of ['README.md', 'RUNSHEET.md']) {
        for (const match of read(name, rel).matchAll(/`([a-z]+_[a-z_]+)`/g)) {
          if (!prefix.test(match[1]) || AGENT_TOOLS.has(match[1])) continue;
          assert.ok(catalogue.has(match[1]) || kitTools.has(match[1]), `${rel} names ${match[1]}, which is not a platform tool`);
        }
      }
    });

    test('has the required files, and says honestly whether it was run', () => {
      for (const rel of REQUIRED_FILES) assert.ok(fs.existsSync(path.join(EXAMPLES, name, rel)), `${rel} is missing`);
      const skills = fs.existsSync(path.join(EXAMPLES, name, 'skills')) ? fs.readdirSync(path.join(EXAMPLES, name, 'skills')) : [];
      assert.ok(skills.length >= 1, 'at least one skill under skills/<name>/SKILL.md');
      for (const skill of skills) {
        const text = read(name, path.join('skills', skill, 'SKILL.md'));
        const front = /^---\nname: ([a-z0-9-]+)\ndescription: (.+)\n---\n/.exec(text);
        assert.ok(front, `${skill}: frontmatter with name and description`);
        assert.equal(front[1], skill, `${skill}: the name is the folder name`);
      }
      const verified = read(name, 'VERIFIED.md');
      const notWorking = /\n## Not working yet\n([\s\S]*?)(?=\n## |$)/.exec(verified);
      assert.ok(notWorking && notWorking[1].trim().length > 0, 'VERIFIED.md has a filled "Not working yet" section');
      const notRun = /Not run against a live organization yet/.test(verified);
      assert.ok(notRun || /\n## Live runs\n[\s\S]*\d{4}-\d{2}-\d{2}/.test(verified), 'VERIFIED.md says it was not run, or records a dated run');
      if (notRun) assert.match(read(name, 'README.md').split('\n').slice(0, 6).join('\n'), /Not run against a live organization yet/, 'the README says so at the top');
      assert.match(read(name, 'PROMPT.md'), /```text\n[\s\S]+?```/, 'PROMPT.md holds the exact prompt');
      assert.match(read(name, 'RUNSHEET.md'), /## Cost ceiling/, 'RUNSHEET.md states a ceiling');
    });

    test('schedules are created off, with shapes the platform accepts', () => {
      const file = path.join(EXAMPLES, name, 'schedule.json');
      if (!fs.existsSync(file)) return;
      for (const schedule of JSON.parse(fs.readFileSync(file, 'utf8'))) {
        assert.equal(schedule.enabled, false, `${schedule.name}: created off`);
        assert.ok(SCHEDULE_TYPES.has(schedule.schedule_type) && schedule.schedule_config, `${schedule.name}: type and config`);
        assert.ok(schedule.prompt && schedule.name, `${schedule.name}: name and prompt`);
        for (const key of Object.keys(schedule.metadata || {})) assert.ok(SCHEDULE_METADATA.has(key), `${schedule.name}: metadata ${key}`);
        const pre = schedule.metadata?.precondition;
        if (pre) {
          assert.equal(pre.type, 'board_has_work');
          assert.ok(['claimable', 'active'].includes(pre.work));
          assert.ok(['every_minutes', 'every_hours', 'daily', 'weekly', 'monthly'].includes(schedule.schedule_type), 'a precondition needs a repeating schedule');
        }
      }
    });

    test('holds no secret, id or customer name, and explains every placeholder', () => {
      const readme = read(name, 'README.md');
      for (const file of filesOf(path.join(EXAMPLES, name))) {
        const text = fs.readFileSync(file, 'utf8');
        const rel = path.relative(EXAMPLES, file);
        assert.equal(lintInstruction(text).findings.filter((finding) => finding.rule === 'plaintext-secret').length, 0, `${rel}: looks like a secret`);
        assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, `${rel}: an id; use a <YOUR_…> placeholder`);
        assert.doesNotMatch(text, /\b(Acme|Globex|Initech|TOOEASY)\b/, `${rel}: an organization name`);
        if (file.endsWith('.json')) {
          for (const match of text.matchAll(/<YOUR_[A-Z0-9_]+>/g)) assert.ok(readme.includes(match[0]), `${rel}: ${match[0]} is not explained in README.md`);
        }
      }
    });
  });
}
