# junis-kit

One skill, one MCP server and one installer for operating the Junis platform
from any coding agent. This file is for agents and people working on the kit
itself; users of the kit read `README.md`.

## Layout

| Path | What it is |
| --- | --- |
| `skills/junis/SKILL.md` | The skill. Under 500 lines; routes each job to the reference files it needs. |
| `skills/junis/references/*.md` | 21 reference files, one level deep. Each starts by saying when to read it. |
| `skills/junis/scripts/junis.mjs` | The only executable: command line, stdio MCP bridge (`mcp`, `mcp --lazy`) and installer. Node 18+, no dependencies. |
| `skills/junis/scripts/lib/` | Its modules: argument parser, config, http, error advice, error codes (exit code and `action` per code), remote MCP client, External API client, bridge, kit tools (including browser login), browser opener, run (job handles), destructive-call rules, lint, JSONC reader, snapshot, doctor, installer, agent catalogue, caller identity (origin), build fingerprint. |
| `kit.json` | Single source for name, version and descriptions. `scripts/build-manifests.mjs` generates every manifest from it. |
| `.claude-plugin/`, `.mcp.json`, `hooks/` | Claude Code plugin and marketplace. |
| `plugin.json`, `mcp.json`, `.codex-plugin/`, `.cursor-plugin/`, `.agents/plugins/`, `gemini-extension.json` | Generated manifests for the other agents. Do not edit by hand. |
| `GEMINI.md` | Context file of the Gemini CLI extension. Written by hand; keep it in step with the bridge's tools. |
| `README.md`, `README.ko.md`, `SECURITY.md` | User-facing documents in English and Korean, and the disclosure policy. Change both READMEs together. |
| `tests/` | `node --test` suites against an in-process mock of the External API and the hosted MCP server. |
| `agents/` | Claude Code plugin agents. `junis-run-reader` reads a long run with read-only tools and returns what failed. |
| `examples/` | Squad examples (a `squad.json` with its README, skills and run sheet; rules below) and two front-end examples (`live-dashboard`, `personal-assistant`). |
| `evals/` | `claude plugin eval` cases with MCP mocks: behaviour of the skill in a real, isolated Claude Code session. Claude Code is the only agent with behaviour evals. `evals/history/<version>.md` keeps one summary per release (`scripts/summarize-evals.mjs`). |
| `docs/` | Architecture decision, methodology synthesis, the command line contract (`docs/CLI.md`: exit codes, error JSON, every error code) and the release steps (`docs/RELEASING.md`). |
| `.github/` | CI (`npm run check` on Node 18 and 20), code owners, issue template. |
| `CHANGELOG.md` | One entry per release tag; add a line under "Unreleased" with each user-visible change. |
| `research/` | Internal notes the kit was built from. Ignored by git, never shipped. |

## Rules

- No credential anywhere in the repository. Tests use keys containing
  `testkey`; `tests/skill.test.mjs` fails on anything else that looks like a
  key.
- Nothing here talks to a real Junis tenant. Tests use `tests/helpers/mock-junis.mjs`;
  evals use `evals/mocks/`. Manual checks against production need a throwaway
  organization and the user's consent.
- The scripts stay dependency-free and Node 18 compatible, so the same file
  runs inside every agent's MCP launcher.
- `tests/fixtures/tools-list.prod.json` (the recorded hosted catalogue) is
  rewritten only with `npm run fixture -- <path to the hosted MCP server's
  tools/list snapshot>`, never by hand: `tests/skill.test.mjs` compares its
  SHA-256 with `tests/fixtures/tools-list.source.json`. Then fix the numbers
  the documents state (`npm run check` names them) and measure the hosted
  guide again (`guideK`). Before shipping a change to the hosted tools, compare
  the copies across repositories with the platform's contract-copy check.
- A new error code needs a row in `lib/error-codes.mjs` and in `docs/CLI.md`
  (`tests/cli.test.mjs` collects the codes from the scripts and fails until
  both have it).
- The confirmation hook (`hooks/hooks.json`) runs on every Bash call on
  purpose. A per-handler `if` condition (`Bash(*junis*)`, `Bash(node *)`,
  `Bash(* node *)`) would start fewer processes, but the hook also catches the
  kit run inside quotes (`bash -c "node <copy> api DELETE …"`) and as
  `node.exe`, which those patterns miss unless Claude Code splits the quoted
  command; that was not verified in a live session (2026-12-13), so the
  matcher stays as it is until it is.
- Change `kit.json`, then run `npm run manifests`. `npm run check` fails when
  a manifest or a version string drifts.
- To release a version, follow `docs/RELEASING.md` step by step (eval run and
  its summary, fixture, `--set-version <x.y.z>`, CHANGELOG, the pinned tag in
  both READMEs and in `SECURITY.md`, the `v<x.y.z>` tag in the same push so
  users can pin it with `JUNIS_KIT_REF`). Leave `version` out of `.claude-plugin/plugin.json`: Claude
  Code then updates on every pushed commit instead of skipping an unchanged
  version string. That also means every commit on `main` reaches plugin users.
  Users who need a fixed version pin a tag.
- Skill text: third person, no model identifiers as facts (they change; the
  skill says `list_llm_models`; the only exception is the example list of
  direct GPT entries in operating rule 3, kept current with the platform),
  no customer names, no internal ids, frontmatter limited to the six portable
  fields.
- Shipped text and code comments never name internal repositories; say "the
  platform" or "the hosted server". Names users see in the web app, such as
  the `junis-magic-auto` key, are fine.
- User-facing claims match what is tested: behaviour evals run in Claude Code
  only, the other agents have install and MCP handshake tests. Update the
  "Tested with" table in both READMEs when that changes.
- Behaviour changes to the skill are proven with an eval case, not by reading.

## Examples

A squad example is a folder under `examples/` with a `squad.json`
(`junis.squad/v1`). `tests/squad-examples.test.mjs` checks every one; the
front-end examples without `squad.json` are not squad examples.

Required files:

| File | What it holds |
| --- | --- |
| `README.md` | Opens with "Not run against a live organization yet." until a live run is recorded. What the squad does, its tree, every `<YOUR_…>` placeholder and what to put there, the install steps (`squad_plan` → `squad_apply`, skills, attaching the root under the orchestrator, board and schedules) and the expected model calls. |
| `squad.json` | The squad document. No `model` unless the agent needs a kind of model (RAG: a Gemini placeholder); people pick models with `list_llm_models`. |
| `skills/<name>/SKILL.md` | At least one skill the squad uses, with `name` (the folder name) and `description`. |
| `PROMPT.md` | The exact prompt the example was made from, the date, the kit version and the model. |
| `VERIFIED.md` | What was checked offline, the live runs (dated) and a filled "Not working yet" section: what the platform cannot do for this use and the workaround the example uses. |
| `RUNSHEET.md` | Commands for one run in a throwaway organization, what to look at, and a ceiling of model calls. |
| `schedule.json`, `board.json` | Optional: the schedules (an array of `create_schedule` arguments) and the squad board (`squad_board_save` arguments). |

Before publishing an example:

1. No key, token, password or webhook secret, not even a fake one that looks real.
2. No customer, person or organization name, no internal id or UUID; `<YOUR_…>` placeholders only, each explained in the README.
3. No model identifier as a fact; models come from `list_llm_models` (a RAG agent gets `<YOUR_GEMINI_MODEL>`).
4. Every tool is a documented agent tool (`references/agent-tools.md`), the `sandbox` group or `agent_tool:<an agent of the document>`.
5. No tool that deletes, pays or sends to people outside the organization; a draft for a person to send instead.
6. Schedules are created off (`"enabled": false`) and switched on after a manual run.
7. Every instruction passes `junis lint` with the document's `output_key` values; `{key?}` for anything that may be empty.
8. Every agent that reads another's output says what to do when it is empty.
9. Text from tools, users or documents is treated as data (the injection block of `references/instructions.md`).
10. The README states the expected model calls; the run sheet states the ceiling.
11. `VERIFIED.md` says "Not run against a live organization yet" until a dated live run is recorded, and lists what does not work yet.
12. `npm run check` passes.

## Commands

```
npm test                          # unit and integration suites
npm run check                     # manifests in sync + tests
claude plugin validate .          # manifest and skill structure
claude plugin eval . --no-publish --trust-plugin      # behaviour, with a no-plugin baseline
node skills/junis/scripts/junis.mjs --help
```
