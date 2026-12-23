# Agent settings

Read this when creating an agent or changing any of its fields. The authority
for field names is the tool schema: `junis_describe_tool create_agent` or
`tools describe create_agent`.

## Contents

- Fields for every agent
- Fields for LLM and RAG agents
- Fields for containers
- Web search
- Vision
- Structured output
- Agents as tools
- What update can and cannot do

## Fields for every agent

| Field | Default | Notes |
| --- | --- | --- |
| `name` | required | Unique in the organization. Use letters, digits and underscores, starting with a letter (`ReviewCollector`, `review_collector`). Spaces, hyphens and other characters are turned into underscores at run time: `agent_tool:<name>` still resolves by the stored name, but the model sees and calls the sanitised name, so routing rules and hand-over targets must use that form. Create and rename both refuse a name that is taken or that becomes another agent's name after this clean-up (`My Agent`, `My-Agent`). Choose the name once. |
| `agent_type` | required | `LLM_AGENT`, `RAG_AGENT`, `SEQUENTIAL_AGENT`, `PARALLEL_AGENT`, `LOOP_AGENT`. The single tools cannot change it; the `agent` object of an `apply_team_changes` update and `PUT /management/agents/<id>` can (not on the orchestrator) and discard the old type's settings, so prefer a new agent. |
| `description` | none | Routing agents read it to decide hand-overs. Write what the agent takes and returns. |
| `is_active` | true | Set through `update_agent` or the batch `agent` object (the single `create_agent` has no such field; new agents start active). Inactive agents are not loaded. |
| `is_tool_agent` | false | Must be true for the agent to be callable as `agent_tool:<name>`. Always true for RAG agents. Cannot be set on an orchestrator. |
| `max_llm_calls` | 300 | Limit of model calls per run; passing `null` stores 200. Read only from the orchestrator. |
| `streaming_enabled` | true | |
| `profile_image_url` | none | Shown in the web app. |
| Payment fields | off | `wallet_address`, `payment_enabled`, `price_per_use_usdc_micro`, `payment_network` for agents that charge per use. |

## Fields for LLM and RAG agents

| Field | Default | Notes |
| --- | --- | --- |
| `model` | a platform default | Always pass it, taken from `list_llm_models`. See [models.md](models.md). |
| `instruction` | empty | See [instructions.md](instructions.md). |
| `reasoning_effort` | `none` | `none`, `low`, `medium`, `high`, `max`. At run time `xhigh` counts as `max`, `minimal` as `low`, `off`, `disable` and `disabled` as `none`, and any other word as `none`. Guidance in [models.md](models.md). |
| `temperature` | 0.7 | Stored as 0.7 when omitted. Dropped for current Claude and GPT, and for Gemini through OpenRouter; sent to direct `gemini/` models and RAG agents, so set 1.0 there. |
| `max_output_tokens` | 64000 | Leave unset. Lower values cut answers short, especially with reasoning on. |
| `include_contents` | `default` | `default` or `none`. Set it explicitly. See [handoff.md](handoff.md). |
| `output_key` | an underscore before every capital + `_output` (`SEOWriter` → `s_e_o_writer_output`) | At most 255 characters. Always set it and read it back. Unique within one flow. |
| `tools` | empty | Names from `list_tools`, plus `agent_tool:<name>` and the group token `sandbox`. See [agent-tools.md](agent-tools.md). |
| `rag_tools` | empty | RAG agents only: exactly one entry `rag_<datastore_id>`. |
| `mcp_platforms` | empty | Platform ids to link. Passing the list unlinks every platform not in it and resets the per-agent tool selection made in the web app. On an existing agent use `link_agent_mcp` / `unlink_agent_mcp`. |
| `web_search_enabled` | false | See below. |
| `vision_enabled` | false | See below. |
| `output_schema` | none | See below. |
| `transform_config` | none | LLM agents only. Makes the agent a transform step that calls no model. See "Step settings". |
| `claude_org_billing` | false | LLM agents only. Bills the agent's Claude calls to the organization's linked Claude Console organization instead of Junis credits. See "Claude organization billing". |

Fields that are stored but do nothing: `tool_prefix`,
`aggregation_instruction`. `top_p` and `top_k` cannot be set.

Built-in answer checking (`verify_enabled`, `verify_rubric`): after each
answer a separate scorer grades it on the rubric's dimensions and can have it
rewritten (extra model calls, billed). `create_agent` and `update_agent` take
both when their schema lists them; otherwise set them in an
`apply_team_changes` action ([build-and-verify.md](build-and-verify.md)) or
with `junis_api` (`PUT /management/agents/<id>` with
`{"verify_enabled": true, "verify_rubric": {…}}`). Add `"evidence": true`, or
`{"dimensions": ["completeness"], "required_tools": ["send_report"], "max_chars": 1500}`,
to the rubric so the scorer also sees which tools completed or failed in that
turn (names and errors only, never argument values or results; the number of
scorer calls stays the same). Use it where a well-written answer can hide a
send that failed. It acts only when Junis has turned the verifier on for the
organization (Junis enables this for an organization on request). For
quality control from here, build a generate-and-review loop
([squad-design.md](squad-design.md)).

## Claude organization billing

An owner or admin links the organization's own Claude Console organization once,
in the web app (Team settings → Claude organization billing). Linking cannot be
started from here: the approval is bound to the browser that started it. Read
the state with `junis_api` (`GET /management/claude-billing` → `available`,
`status`: `not_linked`, `linked` or `unlinked`, and the web address to send the
person to for linking).

After that, `claude_org_billing: true` on an LLM agent with a direct
`anthropic/claude-*` model runs that agent's Claude calls on the customer's
Claude organization: Junis credits are 0 and usage shows as "Claude org billing"
with no amount. Squads, tools, MCP, schedules and streaming behave the same.
Side calls (the web search tool, Claude Skills, code execution, summaries, the
verifier) stay on Junis credits. Turning it on before linking returns 409, a
model that is not direct Claude returns 422, and if the link ends later the
agent answers with a notice instead of running on credits. The same happens
when the linked Claude organization has no credit left or has reached its
spend limit: the turn stops with a notice that says so, nothing is charged to
either side, and it works again once that organization adds credit or raises
its limit in the Claude Console (nothing to change in Junis). A scheduled run
stopped this way is not retried and does not count toward the schedule being
switched off; the schedule stays on and runs again at its next time. The
Claude Console organization that owns the Junis app registration cannot be
linked; the approval page refuses it. Turn it on only when the user asks.

## Fields for containers

| Type | Field | Notes |
| --- | --- | --- |
| Sequential | none | Children run in `order_index` order. |
| Parallel | `map_config`, default none | Without it, children run together. With it, the single child runs once per item of a list. See "Step settings". |
| Parallel | `exit_policy`, default none | Without it, the other children run to the end when one calls `exit_loop`. With `"stop_siblings"` they stop before their next model call. See "Stopping a parallel agent early". |
| Loop | `max_iterations`, default 10 | Set it explicitly: 3 for review loops, 1.2 to 1.5 times the item count for processing loops. |

Containers need no model and ignore `instruction` and `output_key`. A container
without children is skipped silently.

Limits that always apply to loops: 20 minutes and 50 tool calls per iteration;
a child that repeats nearly the same output without calling tools is stopped;
the first `exit_loop` of a child that used tools but wrote no text is refused
once, so the child writes its result first.

## Web search

`web_search_enabled=true` behaves differently by model family:

| Model family | What happens | Works alongside other tools |
| --- | --- | --- |
| Claude | The provider's hosted search | Yes |
| Gemini 3 and later | The provider's search grounding | Yes; verify in a test run that a search really happened |
| GPT, models through OpenRouter, Gemini before 3.x | The `openai_web_search` tool is added to the agent | Yes |

There is no setting for search depth. Use one search method per agent. For
page content rather than search results, use a fetch tool or a scraping
platform ([agent-tools.md](agent-tools.md)).

## Vision

`vision_enabled=true` lets the agent read images and files attached to the
request or given as URLs. The model must accept images; if it does not, the
attachments are dropped without an error. `list_llm_models` has no image flag:
check the model's description, or test with one image. Say in the instruction
what to look for in the image.

## Step settings

Two optional settings change how an agent runs. Leave them out and nothing
changes. Patterns and rules are in [squad-design.md](squad-design.md),
patterns 4a and 4b.

| Setting | On | Value |
| --- | --- | --- |
| `map_config` | `PARALLEL_AGENT` | `{"input_key": "plan_output.urls", "output_key": "summaries", "max_items": 20, "concurrency": 5}`. `max_items` 1 to 100, `concurrency` 1 to 10. Optional: `item_timeout_seconds` (30 to 3600) and `on_item_error` (`"null"`, the default, or `"entry"`: a failed item becomes an object with `_item_error`). |
| `transform_config` | `LLM_AGENT` | `{"inputs": ["a_output"], "steps": [{"op": "unique", "by": "url"}]}`. Up to 10 inputs and 20 steps. |

- Set them with `create_agent` or `update_agent`. If the tool does not list
  the parameter (an older hosted server), set it in an `apply_team_changes`
  action or with `junis_api` / `api PUT /management/agents/<agent id>`.
- On update, a missing field leaves the stored value alone. To remove one,
  list it in `clear_fields`, or send `{}` through `junis_api`.
- A value that breaks the rules is rejected with the reason. Sent to the
  wrong agent type, it is not stored: `create_agent` and `update_agent` say so
  under `warnings`, `squad_plan` reports an error, and `apply_team_changes`
  returns no warning, so read the agent back after using it.
- `get_agent` returns both fields. `get_agent_effective_config` adds a
  `for_each_step` or `transform_step` block that explains what will run.
- `clone_agent`, squad files and version rollback carry both settings. A
  clone has no sub-agents, so a cloned for-each agent needs its worker added.
  A squad file lists the settings only on agents that use them; write `null`
  to remove one.

### Stopping a parallel agent early

`exit_policy` on a `PARALLEL_AGENT` (plain or for-each) says what happens to
the other members when one direct member calls `exit_loop`. Use it when the
first member to finish makes the rest unnecessary: several sources searched
for the same fact, or a for-each step that looks for one match.

| Value | When a direct member calls `exit_loop` |
| --- | --- |
| not set (default) | Only that member ends. The others run to the end. |
| `"stop_siblings"` | The others skip their next model call and end without text. A for-each step runs no later batch. |

- A model call or tool already running is not cut short: it finishes and is
  billed as usual. What is saved is the calls after it.
- At least one direct member (in a for-each step, the worker) needs
  `exit_loop` in its `tools`. An `exit_loop` called further down, by a child
  of a loop or sequential member, only ends its own loop. With no such
  member the setting never takes effect: the `PUT` response says so under
  `warnings`, and `squad_plan` reports `parallel_exit_never_triggers`.
- A stopped member writes nothing to its `output_key`; the key keeps its
  previous value. Read it as `{key?}`. In a for-each step an item that was
  stopped or never started is `null`, or
  `{"_item_error": true, "index": <position from 0>, "error": "stopped"}`
  with `"on_item_error": "entry"`.
- Have the member that calls `exit_loop` leave its result as text or in
  `final_report`. If it ends without text and the others are stopped, the
  parallel agent returns no text.
- Set it as the External field `exit_policy`: `junis_api` / `api PUT
  /management/agents/<agent id>` with the body
  `{"exit_policy": "stop_siblings"}` (also on `POST /management/agents`), or
  with `create_agent` / `update_agent` when the tool lists the parameter.
  Omitting it or sending `null` leaves the stored value alone, `""` clears
  it, and any other value is refused with 422. On another agent type it is
  not stored and the response says so under `warnings`.
- `get_agent` returns `exit_policy` as `null` or `"stop_siblings"`.
  `clone_agent`, squad files and version rollback carry it. A squad file
  lists it only on agents that use it; write `null` to remove it.

## Structured output

`output_schema` takes a JSON Schema whose root is an object with properties.

- An empty object `{}` clears it; omitting the field leaves it unchanged.
- Express optional fields as `{"type": ["string", "null"]}`; some providers
  treat every property as required.
- With tools attached, some model families enforce the schema only through
  the instruction. Keep an output contract in the instruction.
- On the orchestrator it applies only to answers the orchestrator writes
  itself, not to a sub-agent's answer after a hand-over.
- `create_agent` and `update_agent` do not take `output_schema`. Set it in an
  `apply_team_changes` action, or with `junis_api` / `api PUT
  /management/agents/<agent id>` and the body `{"output_schema": {…}}`, then
  read the agent back.
- With `output_key` set, the key holds the parsed JSON and a reply that is not
  JSON fails the step. The schema may be at most 64 KB.

## Agents as tools

An agent with `is_tool_agent=true`, named in another agent's `tools` as
`agent_tool:<name>`:

- runs in its own context, which keeps the caller's context small;
- receives only the request text the caller wrote, plus a copy of the session
  state, so `{key?}` works but history does not;
- returns its final text to the caller, who writes the actual answer;
- writes its `output_key` value back to the caller's state, so later agents
  can read it with `{key?}`.

Use a sub-agent instead when the agent should take over the conversation and
its answer should reach the user unchanged (for example exact JSON).

If the target lacks `is_tool_agent=true` or the name does not match, the tool
is dropped with only a log entry and the caller simply does not have it.

## What update can and cannot do

- `update_agent` changes only the fields you pass.
- `instruction` is replaced whole. For edits use `patch_agent_instruction`.
- `tools`, `rag_tools` and `mcp_platforms` replace the whole stored list, and
  an empty list removes everything. Read the agent, add to what is there, send
  the full list, and check with `get_agent`.
- An empty string is ignored and a number cannot be unset. `clear_fields=[…]`
  empties `description`, `profile_image_url`, `tool_prefix`,
  `wallet_address`, `tools`, `rag_tools` and `mcp_platforms`.
- The kit asks the user before an `mcp_platforms` list (it unlinks every
  platform not in it), an empty list, or a non-empty `clear_fields`.
- The response lists `warnings`: settings that have no effect (unknown field
  names, which are ignored; a container's `instruction` or `output_key`;
  `max_llm_calls` on a sub-agent; `max_iterations` outside a loop;
  `map_config` or `transform_config` on the wrong agent type, and the settings
  a transform step no longer uses;
  `tool_prefix`; `aggregation_instruction`) and common traps (strict `{word}`
  placeholders, `include_contents="none"`). Read them after every create and
  update.
- `model` and `tools` are not checked when saved: an unknown tool is skipped at
  run time and an unknown model makes the agent fail. `include_contents` values
  other than `none` mean `default`. Take every value from `list_llm_models` and
  `list_tools`.
- A RAG agent is created with `reasoning_effort` `none` and
  `include_contents` `default`, whatever you pass. Effort can be raised later
  with `update_agent`; it takes effect on Gemini 3 models.
- Changing the model of a RAG agent to a non-Gemini model is accepted and then
  retrieval silently stops working.
- After changing a model, test in a new session.


## More agent settings (2026-12-14)

- **After each turn (`post_turn_hooks`)**: fixed work that runs without a model after the turn — `[{name, skill, entry: "module:function", when: "success"|"always", timeout_s: 5-120}]`, at most 3, the skill must be a code-execution skill assigned to the agent. The function gets `ctx` (session_id, turn_key, outcome, agent_id, organization_id, hook, attempt — no user text) and returns JSON; `wiki_writes: [{file_key, content, mode?, expected_version?}]` writes shared wiki pages (5 pages, 20,000 characters, only when the agent has wiki write tools, only on a person's turn). Sandbox time is billed; use `ctx.turn_key` to stay idempotent. Runs: `GET /management/agents/<id>/turn-hook-runs`.
- **Pinned wiki pages and wiki scope**: `pinned_context_docs` (≤5 shared wiki file keys, 8,000 characters each, 16,000 in all) go into the agent's system instruction every turn — use it for an agent that reads the same pages every turn; anyone talking to the agent can ask about them. `wiki_access` `{read_prefixes, write_prefixes, auto_write_tools}` narrows what the agent may read and write (a missing key = everything; it never widens what the person may do). Not for RAG agents.
- **Harness profile**: `harness_profile: "minimal"` trims the platform's own instruction blocks; it takes effect only on frontier models (`get_agent_effective_config` shows `harness_in_effect` and why not). Keep the default until it is measured for your squad.
- **Phone calls**: `phone_call_enabled` on an LLM agent attaches `call_user` and `phone_call_control` (do not list them yourself). Turn the organization's phone calls on first (Team settings › Phone calls, `set_phone_call_settings(enabled=true)`, or `PUT /management/voice-calls/settings`) — an organization admin can do both steps; no platform operator is needed. Then each person saves one number (one per person per organization) and agrees at Settings › Phone (`/settings/phone`). From here a number can also be set up with `vouch_phone_call_number` (a number the organization verified itself; needs `accept_partner_verified_numbers`) or, for an app user, `send_app_user_phone_code` → `verify_app_user_phone_code`; agreeing to calls stays the person's own step. `set_phone_call_settings` also holds `call_any_number` (agents get `call_number` for a number given in a conversation; no verification or consent) and `inbound_calls` (a call to the Junis number reaches the organization only from a number it called in the last 30 days or a verified number) — both off unless set, each removes a safeguard, so ask first. Read the settings' `readiness` warnings — a calling agent works best with reasoning effort none or low, visible answers, no JSON output and no RAG. Calls are refused with a reason (not_configured, org_setting_off, agent_toggle_off, no_number, no_consent, opted_out, quiet_hours, user_daily, org_daily, insufficient_credit, unattended, …); a schedule may call only when `allow_from_schedules` is on and only the person who made it.
- **Call engine (measuring only)**: the settings' `engine` is `elevenagents` (the usual) or `cascade` (Junis's own listen-and-speak pipeline, kept to compare speed and interruptions). Leave it unset unless the owner is measuring: it applies only when the server dials through its own bridge and that bridge has it set up, otherwise calls open with ElevenAgents; the settings show `engines` only on such a server. `null` forgets the choice. Details: the platform's `app/docs/VOICE_CALLS.md` sections 15–16.
- **Coding agents**: `code_agent_run` (Claude Code, Codex or Gemini CLI in a sandbox) is attached by an admin; it needs the server template, the organization's code sandbox in "only these hosts" mode with the vendor hosts, and the engines with Org Key names (`PUT /management/code-agents`). Run long work inside a background task.
- **Turn labels**: `annotation_schema` `{label: [values]}` lets the agent's `turn_annotation` tool label turns; `GET …/turn-outcomes?label=<label>` counts by them.
