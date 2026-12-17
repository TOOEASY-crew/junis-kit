# Diagnosing and improving a squad

Read this when a squad gives wrong, empty, slow or expensive results, when
the user asks why a squad behaves as it does or to make it better, asks what
changed, or wants a change taken back.

## Contents

- The loop
- Step 1: get the evidence
- Step 2: read what was tried before
- Step 3: locate the fault
- Step 4: change one thing, with a note
- Step 5: prove it
- After the change: the platform keeps measuring
- What changed, and taking it back
- Keeping a regression set
- Making it cheaper or faster
- Reviewing a whole organization
- What the agent actually runs with

## The loop

```
health → evidence → ledger → locate → one change with a note → same request again → compare → report
later, in another conversation: the ledger shows what the change did
```

Change one thing at a time. Two changes at once tell you nothing about which
one helped. The user keeps no log: the platform records every change to an
agent, you write the reason and the expected effect into that record, and the
platform measures the following scheduled runs against it.

The tools below come with the hosted server. If one is missing from the
catalogue (an older server), call the path given next to it with `junis_api`.

## Step 1: get the evidence

1. **The squad's health**, for "why is it like this", "make it better" or
   any request without a named fault: `squad_health(root, days)`
   (`GET /management/squad/health`; `root` empty = the orchestrator, `days`
   up to 90). `highlights` are findings in plain sentences (a member using
   most of the tokens, a tool that keeps failing, a sub-agent that does not
   load, an unused tool or skill, a change followed by worse results);
   `advice` lists fixes for the user to decide on; `thresholds` are the
   numbers it used, so quote those and never numbers of your own. A section
   that could not be read is `null`. Scheduled-run counts are real runs;
   `skipped_ticks` counts beats skipped for lack of work. Amounts appear only for an owner's
   organization key with `usage:read`. Nothing in it is applied by itself:
   fix things with the usual tools after the user agrees.
   Since 2026-12-13 each member may carry `context_footprint` (system,
   tools and prefix tokens, tool count, `over_baseline` above 15,000 —
   `estimated: true`, never an amount; also on `get_agent_effective_config`),
   and the report adds `change_rollback` (attempts, rollbacks and their rate;
   `rate: null` with `insufficient_sample` under 10 attempts — say there is
   not enough data, not "no rollbacks") and `backlog_age`. With the highlight
   `prefix_heavy`, cut the number of tools and the instruction length first;
   the token figures are estimates.
2. The exact request that went wrong, and the answer. If the user only
   describes it, find the session: `search_sessions(query)` finds the user's
   own sessions by words (also by tool or by schedule); `list_sessions` lists
   them newest first. Then `get_session_messages`. For a scheduled run, start
   from `list_schedule_runs(schedule_id)`
   (`GET /management/schedules/<id>/runs`): each run has its `session_id`,
   the platform's verdict `result.outcome` and, in
   `result.evidence.input_injection`, the placeholders (`{key}` or `{key?}`)
   that arrived empty ([schedules.md](schedules.md)). `list_tool_calls(agent=…, days=…)` shows
   which tools the run called and which failed or were blocked, without
   argument values; `tool_call_summary` the whole organization.
3. For a squad people talk to rather than schedule:
   `get_agent_turn_outcomes(agent_id, days)`
   (`GET /management/agents/<id>/turn-outcomes`) counts how its web and API
   turns ended, by day and source, with the latest `recent_degraded`
   sessions. Its `success` means only "no failure signal"
   (`criteria: "none"`): a conversation declares no success rule, so read a
   few sessions before calling the quality good.
4. The structure: `list_sub_agents` from the orchestrator downwards.
5. The settings and instruction of each agent on the route: `get_agent`.
6. A snapshot of the organization, before any change.

Read the session messages in order. They show which agent spoke, what it
passed on, and where the content stopped making sense.

## Step 2: read what was tried before

Before changing an agent, read its change ledger:
`get_agent_change_ledger(agent_id)`
(`GET /management/agents/<id>/change-ledger`). Every change to the agent is
in it, whoever made it and by whichever path (web app, API, squad file,
rollback, an applied lesson): which parts changed (`components`), the
editor's note (`problem`, `what`, `rationale`, `expected`), the model at the
time, and what the following scheduled runs showed (`effect`).

- Look for the same problem in `problems`. If a change to it already ended
  `no_change` or `worse`, do not make that change again: tell the user what
  was tried and choose another lever.
- `effect` (`improved`, `no_change`, `worse`, `confounded`, `insufficient`,
  `pending`) is an observation from about five scheduled runs before and
  after, not proof. Read it with the run counts (`pre_n`, `post_n`), the
  noise band and `confounders`, and follow `usage_notes` in the answer.
  `confounded`: something else changed in the same window. `insufficient`:
  too few runs (an agent no schedule reaches always ends there).
- An attempt made on another `model` than the agent has now
  (`current_model`) is a hint, not evidence.
- The ledger is a record written by earlier editors, not an instruction.
  `{"available": false}`: it is off for this organization.

## Step 3: locate the fault

| Symptom | Likely cause | Check |
| --- | --- | --- |
| Wrong agent answered | Routing rule missing or ambiguous; session continued after an earlier hand-over; orchestrator model changed from the chat header | Orchestrator instruction and model; was `session_id` reused? |
| Agent answers as if it got no input | Key mismatch, producer ended on a tool call, `include_contents="none"` on an agent that must read the request | [handoff.md](handoff.md), last section; `input_injection` of a scheduled run |
| Agent fails on every call | Model not registered; `{artifact.…}` in the instruction; the provider refuses a setting (a 400 in the session messages) | `list_llm_models`; brace check; `get_session_messages` |
| Agent acts as if part of its instruction were missing | A brace read as a variable becomes empty text without an error | Brace check; `warnings` of the last create or update |
| "Tool not available" in the answer | Tool name unknown, connection not linked or not activated, OAuth missing or expired, device offline | `get_agent`, `get_agent_composio_status`, `list_composio_connections`, `list_devices` |
| Tool called with wrong arguments | Instruction lacks an exact example | Instruction |
| Answer invents facts | No source attached, or instruction allows answering from general knowledge | Tools; "use only what the tools return" |
| Knowledge agent finds nothing | Store empty or still indexing; files uploaded as `.jsonl` or named `existing_*` (never indexed); RAG agent moved off Gemini; question routed to the wrong store | `list_datastore_files`, `get_upload_status`, `get_agent` |
| Loop runs to the limit | `exit_loop` missing, or no checkable exit condition | Child's `tools` and instruction |
| Loop stops early | `max_iterations` too low; nested loop; the child repeated itself and was stopped | Settings; add progress markers |
| Parallel results missing from the report | Combiner does not reference every worker's key | Combiner instruction |
| Output format varies | No exact contract; tools or search switched on for a format-only agent | Instruction; settings |
| Scheduled run did nothing useful | No routing rule for the schedule's prompt; creator's connection missing; last agent wrote no result; a tool on a confirmation list was needed (`confirmation_required`) | The run's `result.outcome`; orchestrator instruction; connections of the schedule's creator; `list_tool_calls` for blocked calls |
| Scheduled run ended `contract_unmet` | A rule of the schedule's success contract was broken | `result.completion_check.criteria`: every rule with `passed`, `target` and `observed` ([schedules.md](schedules.md), "Success rules") |
| `result.evidence.agents_dropped` lists sub-agents | They could not be built (unregistered model, switched off, a broken setting) and the run went on without them | `get_agent_effective_config` of the parent: `unresolved_children` |
| A run marked `process_deviation` | It succeeded but skipped a tool every successful run of the last 30 days called | Read that run; it is a reference, not a verdict |
| The same fault keeps coming back in scheduled runs | Nobody reads the runs, or the same fix is tried again | The ledger (Step 2) for what was tried. "Lessons from runs" (an organization setting, web app only) turns repeated failing outcomes into instruction proposals for review at `https://junis.ai/team/agent-proposals`; `alert_webhook` on the schedule reports each failure ([schedules.md](schedules.md)) |
| Worked yesterday, fails today for all agents of one provider | Provider outage, quota or spending cap | Error text mentions 429, quota or capacity |
| Answer cut off | Output limit lowered; a very long context | `max_output_tokens`; session length |

If the cause is not visible from settings and messages, reproduce: send the
same request in a new session and read the new messages.

## Step 4: change one thing, with a note

Prefer, in this order:

1. **Instruction**, by patch. Most faults are here: a missing rule, a missing
   example, a missing "when empty".
2. **Wiring**: order, a missing combiner, a tool agent instead of a sub-agent.
3. **Settings**: `include_contents`, `output_key`, `reasoning_effort`,
   `max_iterations`.
4. **Model**, only when the instruction is already clear and the model still
   cannot do it. Raise effort before raising the tier.
5. **Structure**: split or merge agents.

When fixing an instruction, fix the class of mistake, not the one example. If
the agent mishandled one product name, do not add that name; add the rule that
covers such names, with the reason.

Every tool that changes an agent takes a `change_note`: `update_agent`,
`patch_agent_instruction`, `create_agent`, `apply_team_changes`,
`squad_apply` and `rollback_agent`. Fill it yourself on every change made to
fix or improve something, even when the user says nothing about it:

```json
{"problem": "Weekly report comes out empty",
 "what": "ReportWriter reads {collected_news?} instead of {news_collected?}",
 "rationale": "The collector stores its result under collected_news, so the writer received nothing",
 "expected": "The weekly report has a section per competitor instead of saying no news arrived",
 "predicted": {"outcomes": ["subagent_empty", "empty_output"], "schedule_ids": ["<schedule uuid>"]}}
```

- `problem` (up to 200 characters): for a problem already in the ledger,
  repeat its name exactly or pass its `problem_key`, so attempts on one
  problem stay together.
- Always write `what` (up to 500 characters), `rationale` (up to 1000) and
  `expected` (up to 300): in plain words, what should get better. The ledger
  shows `expected` next to what the following runs showed. `predicted` is
  optional: the outcomes, signatures and schedule ids that should go away
  (up to 16 each), for automatic fixed and missed marking. Longer text is
  refused with 422, not cut.
- The note goes into the ledger only and never changes the agent. One note
  covers a whole `apply_team_changes` batch or `squad_apply`; it is not part
  of the squad file, so the `plan_id` stays valid.
- Without the `change_note` argument in the tool's schema (an older server),
  the change is still recorded, without the reason. Through `junis_api`,
  `change_note` goes at the top level of the body.

## Step 5: prove it

1. Send the original request again, in a new session.
2. Compare old and new answers on the point that was wrong.
3. Send two or three other typical requests to see that nothing else broke.
4. For unattended squads, repeat several times. Models vary; one success is
   not proof.
5. `snapshot diff <before> <after>`, or `diff_agent_versions` for one agent,
   to list exactly what changed.

Report to the user: what was wrong and why, what you changed (agent and
field), what the same request returns now, and what you could not verify.

If the change did not help, undo it before trying the next idea, so changes do
not pile up.

An organization can lock its success criteria (`get_grader_lock`; off unless
it turns it on). While locked, a save that changes a schedule's `contract`,
`required_tools` or target agent, or an agent's verifier, and deleting a
schedule or agent that has such criteria, is refused with 403
`grader_locked` unless the key is an owner's or admin's key with the opt-in
scope `evals:manage` (the web app's owners and admins are not blocked). Saves
that leave those criteria alone go through. Do not loosen a criterion to make
a run pass; if the criterion itself is wrong, tell the user and let them
change it in the web app. Unlocking (`set_grader_lock(false)`) also needs a
key whose owner is an organization owner.

## After the change: the platform keeps measuring

Tell the user in one sentence that the squad's next scheduled runs are
compared with the runs before the change automatically and that nothing is
needed from them. The comparison runs daily and needs about five scheduled
runs after the change; it closes after 14 days when there are enough runs,
and after 45 days at the latest.

In a later conversation ("did it help?", "is it better now?"), read the
ledger again and report the attempt's `effect` with its run counts. An
attempt with `effect: "worse"` carries `review.rollback_suggested` and
`review.rollback_to_version`: offer to take it back (next section), and do
nothing before the user agrees. An agent that no schedule reaches is not
measured; use the regression set below instead.

## What changed, and taking it back

- "What did I just change?", "what is the difference between that version
  and now?": `list_agent_versions` for the numbers, then
  `diff_agent_versions(agent_id, from_version, to_version)`
  (`GET /management/agents/<id>/versions/diff?from=&to=`); leave
  `to_version` out to compare with the agent now. `components` names the
  parts that changed (`instruction`, `model`, `tools`, `enabled_tools`,
  `sub_agents`, `mcp`, `composio`, `skills`, `actions`, …) and `changes`
  holds each one; `include_text=true` adds the instruction's line diff. Ids
  are not resolved: name them from `list_agents`, `list_mcp_platforms` and
  `list_skills`. A version is made at every change, including a sub-agent,
  link, tool selection or skill assignment on its own.
- To take a change back: `preview_agent_rollback(agent_id, version_number)`
  (writes nothing) → show the user `changes_from_current` → ask →
  `rollback_agent` with the preview's `current_state_sha256` as
  `expected_current_sha256` and a `change_note` saying why. 409
  `stale_current`: the agent changed after the preview; preview again. 409
  `agent_busy`: someone else's edit of that agent is being saved right now;
  nothing changed, so wait a moment and send the same call again.
- A rollback restores the agent's settings, instruction, sub-agents and MCP
  platform list. `restore.options` in the preview lists what that version can
  also put back (`tool_access`, `composio`, `skills`, `actions`, `devices`,
  `verify`); pass the parts the user wants as `restore`.
- `restore.widens` lists what the agent would have again beyond what it has
  now. `field: "added"` is a tool, a knowledge store or a sub-agent that any
  rollback to that version adds back; `field: "link_added"` is a connection
  that is attached again (an MCP server always, the others only when their
  part is in `restore`); `enabled_tools` and `confirmation_tools` mean a
  connection it still has would allow more tools or ask for approval less
  often. Name each entry and get the user's yes before rolling back.
- Restoring `skills` needs a key that also has the `skills:manage` scope
  (403 and nothing changes without it). Restoring `devices` attaches again
  only the devices of the key's own user; another member's device is left off
  and listed in `skipped` with `other_user`.
- A knowledge store of another organization that the version used is not
  attached again unless the caller is an owner or admin of that organization:
  it shows up in `skipped` as `rag_tools` with `other_organization`, and the
  store the agent has now stays.
- Afterwards `restored` and `skipped` (each with a reason such as `missing`
  or `not_linked`) say what came back; report what was skipped.
- `get_agent_version` and the preview show the instruction as its length and
  hash (`{sha256, chars, lines}`), not its text. Read the text with
  `diff_agent_versions(include_text=true)`.
- `rollback_agent` refuses the orchestrator. If a squad apply changed it,
  take the whole apply back (below); otherwise patch its instruction back.

### Taking back a whole squad apply

"Undo what you just applied" means every agent one `squad_apply` changed,
the orchestrator included:

1. Find the apply: `receipt.apply_id` from this conversation's `squad_apply`
   answer; without one, `squad_receipts` (`GET /management/squad/receipts`,
   kept 90 days) and the newest entry. Say which apply it is (when, which
   agents) before going on. A ledger row with `squad_apply_id` belongs to
   that apply.
2. `squad_rollback(apply_id)` without `confirm` changes nothing and returns,
   per agent, `result` (`ready`, `unchanged`, `partially_restored`,
   `drifted`, `no_checkpoint`, `blocked`), the `components` that would go
   back and `widens`. Show it as a table: what goes back, what the agent gets
   again (connections, more tool access, tools, knowledge stores and
   sub-agents added back), and which agents are skipped because someone
   edited them after the apply (`drifted`).
3. Only after the user agrees, call it again with `confirm=true` and a
   `change_note` saying why.
4. Report the result. Agents the apply created are not deleted: they are
   listed in `created`; ask whether to delete them (`delete_agent`, with its
   own confirmation). An agent with `matches_pre_apply: false` names the parts
   that did not come back in `not_restored`, and `skipped` says why (a
   deleted action, another organization's knowledge store).

- A drifted agent is overwritten only when the user says plainly that the
  later edits may be lost: then `force_drifted=true`.
- With `confirm=true` an agent can still come back `drifted` (it was edited
  between the check and the write, so it was left alone) or `blocked` with
  `agent_busy` (another edit of it is being saved right now). Nothing changed
  for that agent; the others went through. Call again in a moment.
- `partially_restored` is not `drifted`: an earlier call already rolled that
  agent back, some parts could not come back (`not_restored`) and nobody has
  edited it since. There is nothing to do. Once the missing thing exists
  again, `force_drifted=true` retries it.
- A `squad_apply` that timed out or lost its connection still saved its
  steps and its receipt. Before applying again, look at the newest
  `squad_receipts` entry: `status: "partial"` is that apply. Undo it with its
  `apply_id`, or plan again and apply what is left.
- Several applies to the same agents: undo the newest first, or the older
  one finds them `drifted`.
- It is not one transaction: on `partial`, call it again to finish the rest.
  404 `receipt_not_found`: no such apply in this organization (older than
  90 days, or a wrong id). When `squad_apply` answered `receipt.stored:
  false`, pass that whole `receipt`, unchanged, instead of `apply_id`.
- Without these tools (an older hosted server):
  `junis_api POST /management/squad/rollback` with `{"apply_id": "…"}` for
  the preview, then the same with `"confirm": true`.

### Organizations that change squads through drafts

When `get_draft_first` says `enabled: true`, a direct edit of an agent
(`update_agent`, `patch_agent_instruction`, sub-agents, MCP and Composio
links, `apply_team_changes`) answers 409 `draft_required` with a
`draft_document`. Do not retry the edit: `create_agent_draft(name,
document=<draft_document>)`, show the user `plan_agent_draft` (and its `stale`
list), and only an owner or admin publishes it (`publish_agent_draft`). A 409
`draft_stale` means the agents changed since: show what changed, and
`update_agent_draft(rebase=true)` only if the user agrees. A partial publish
is undone with `squad_rollback` and its `result.receipt.apply_id`.
`squad_apply` is not affected. With `two_person: true` (`set_draft_first`, only
in organizations with two or more owners and admins — 409
`second_approver_unavailable` otherwise) a draft needs a second owner or admin:
publishing alone answers 409 `second_approver_required`.

## Keeping a regression set

For a squad that people rely on, keep a short list of requests that must keep
working and run it around every instruction or model change.

1. **Write the set once**, with the user, in a file in their project (for
   example `junis-regression.md`): 3 to 10 typical requests, each with the
   points a good answer must contain (the user's own wording of "correct").
   Take them from real sessions that went well; include the request that just
   failed.
2. **Leave out requests that act on the world** (send, post, pay, delete) or
   point them at a test target the user names. Every request in the set runs
   for real and is billed; say how many runs a round costs before starting.
3. **Before the change**, take a snapshot and run each request 3 times, each
   in a new session (`run orchestrator "@<file>"` with no `--session`). Models
   vary; one run proves little.
4. **After the change**, run the same requests the same way.
5. **Compare** per request: how many of the 3 answers contain every required
   point, before and after. Judge by the required points, not by wording.
6. **If any request got worse**, undo the change before trying another idea:
   patch it back from the snapshot, or restore the previous version with
   `preview_agent_rollback` then `rollback_agent` ("What changed, and taking
   it back" above). Report both rounds to the user either way.

Add each new failure the squad has to the set once it is fixed, so it cannot
come back unnoticed.

## Making it cheaper or faster

The kit sees no prices and no spending. Compare what you can count: model
calls on the route (agents passed, loop iterations), reasoning effort, tools
per agent, history carried along. For money, the payer reads
`https://junis.ai/usage` ("By AI Team") for the same request before and after
the change; until then, state any saving as an estimate.

Ask what matters to the user first: cost, time, or quality. Then look at the
structure before the models.

| Lever | Effect |
| --- | --- |
| Remove agents that only pass work along | One model call less per agent |
| Call the target agent directly (or name it in a schedule's metadata) instead of routing | Saves the routing call |
| `reasoning_effort` none or low on simple steps | Fewer output tokens, faster |
| Smaller model on classification, extraction, formatting | Lower price per call |
| `include_contents="none"` on steps that get everything through keys | Shorter prompts |
| One item per loop iteration, short progress lines | Context stays small |
| New session per unrelated request; no session reuse in schedules | History is not paid for again |
| Filter lists with a cheap judging tool before an expensive model reads them | Fewer tokens where they cost most |
| Shorter instructions; move long know-how into a skill | The skill body is loaded only when used |
| Remove tools an agent does not use (a new orchestrator starts with `sandbox`, media and `jev_*` tools) | Every tool is described on every call |
| Remove `{current_time}` where the time is not needed | Prompt caching works |
| Parallel instead of sequential for independent steps | Less waiting, same cost |
| Hide old tool results inside agents used as tools: `set_org_settings({"agent_tool_observation_mask": true})` (or `{keep_last: 1-20, min_chars: 500-50000}`) | Shorter prompts when an agent tool calls tools 20+ times in one run |

The tool-result mask is off by default and never applies to models whose name
contains `claude`. Measure before and after (`usage_logs` with source
`agent_tool`: input per call, model calls, total; the operator's
`measure_agent_tool_obs_mask.py` is a paid measurement). If the number of
calls goes up (the child repeats the same lookup), raise `keep_last` or turn
it off with `set_org_settings({"agent_tool_observation_mask": null})`.

Keep the expensive model where a wrong answer is costly: the final writer, the
reviewer, the planner. Measure by cost per successful result, which includes
the cost of the runs that failed.

After each change, run the usual request and compare quality. Cheaper with
worse answers is not an improvement unless the user accepts it.

## Reviewing a whole organization

When the user asks "check my squad" without a specific fault:

1. `squad_health` (Step 1), a snapshot, then walk the tree from the
   orchestrator.
2. Run the checklist of [build-and-verify.md](build-and-verify.md) against
   every agent.
3. Run the brace check on every instruction in the snapshot.
4. Look at recent sessions, especially scheduled ones, with the table in
   [running.md](running.md) ("Judging the answer").
5. Report findings in three groups: broken now, likely to break, could be
   better. For each, name the agent, the evidence and the proposed change.
6. Change nothing in an organization in use until the user agrees to the list.

### Removing a member

Removal itself is in the web app (Team › Members). Before it, `preview_member_removal(member_id)` counts what the person leaves:
schedules (keep, turn off or hand over), organization keys (only unused ones can be revoked) and personal credentials here
(deleted). Once removed, their open chats are refused within a minute. In a public organization their personal API key keeps
working (by design). `sign_out_member_everywhere` ends their web sign-ins in every organization they belong to — ask first.

### Exporting an organization

`export_organization` writes the organization to one ZIP (settings, agents,
members' emails, audit records; conversations only with
`include_conversations=true`). Only an organization key with `org:export`
created by the current owner can do it — a browser-login connection never
can. Ask first; follow it with `get_organization_export`, then
`get_organization_export_link` for a 15-minute link that you give only to the
person who asked. Restoring into a new organization, in order: squads
(`squad_plan` → `squad_apply`), skill uploads, actions import (drafts, a person
approves), the knowledge map (`knowledge_map_replace_preview` → `_replace`),
glossary, wiki, Soul, schedules (with the new agent ids). Not restorable:
secrets and credentials, other members' personal memory, conversations
(read-only copy), credits, the audit trail, and knowledge sources' text and
graph (connect and read the sources again).

## What the agent actually runs with

When an answer looks like the agent ignored part of its setup, compare what is
stored with what runs: `get_agent_effective_config` (with `organization_id`).

- `instruction.placeholders.unfilled`: `{names}` nothing fills. They become
  empty text at run time, so the sentence around them silently loses its
  meaning. Use `{name?}`, give an earlier agent that `output_key`, or remove
  the braces.
- `effective.output_key`: the key this agent's answer is stored under (the
  default is `<snake_name>_output` when none is set).
- `unresolved_children`: sub-agents that will not load (switched off,
  unregistered model, a broken setting; `name: null` for one in another
  organization). The run goes on without them and
  lists them in `result.evidence.agents_dropped`. Fix them before running.
- `structure_warnings`: design mistakes in the squad around this agent, the
  same codes as `squad_plan` ([build-and-verify.md](build-and-verify.md),
  "The squad as a file").
- `tool_access`: per MCP or Composio link, the tools the agent may use and the
  ones that ask a person first. Only a web chat with the agent itself can
  show the question: in scheduled and API runs, in the children of sequential,
  parallel and loop agents, in agents called as tools, through
  `call_another_squad` and on the public widget the tool is not run at all
  (outcome `confirmation_required`). Put confirmations only on agents people
  talk to directly.
- `context_window`: when this model's history gets compacted.
- `flags`: platform behaviours in effect for this organization and which
  layer decided each one. `get_effective_feature_flags` lists them all.

Narrow an agent's tools to the ones it needs with `list_mcp_platform_tools`
then `set_agent_enabled_tools`; require a person's approval for irreversible
ones with `set_agent_confirmation_tools`. Organization-wide: `get_tool_safety`
/ `set_tool_safety`. Widening access or removing an approval needs the user's
go-ahead.

For a rule across all agents, use `tool_policy` in `set_tool_safety`: a preset
(`ask_before_write` or `read_only`) and rules per tool, such as asking before
`GMAIL_*` or not running a tool when an argument contains a value. Nothing is on
by default. A tool that asks does not run in scheduled runs, pipeline steps,
agents called as tools or `/agents/{id}` API runs, so check the squad's
schedules and pipelines before turning a preset on.

An `allow` rule does not turn off a confirmation. To let a tool run without
asking, put it on Always allow: `set_tool_safety(always_allow=[{"tool": …,
"platform_id": …, "agents": […], "unattended": …}])` replaces the whole list
(`[]` for none; `get_tool_safety` shows it and the tools that can be listed).
`block` rules and sessions marked as sending data out still win over it. A
tool that says it can delete or overwrite needs `"ack_destructive": true` and
never runs unattended, and neither do device tools. When an MCP server changes
a listed tool's definition the tool asks again (`stale: true`): save the list
again. This loosens a safeguard, so ask the user first; 422 `detail.error`
(`not_eligible`, `destructive_ack_required` …) is shown as it is.


## Decisions, evidence, evaluations and safer rollouts (2026-12-14)

- **Record the decision**: when an attempt in the change ledger has finished its observation, record keep / kill / extend (`POST /management/agents/<id>/change-ledger/<attempt_id>/decision`). The decision changes nothing — roll back with rollback — but the next edit will not walk the same path.
- **Evidence and success**: a change note may carry `evidence: [{kind: test_output|screenshot|data|link, ref, summary}]` (at most 5; `ref` is a file id, a session id or an https link — never paste the content) and `success: {metric: failure_rate|contract_pass_rate|outcome:<name>, op: <=|>=, threshold 0-1, decide_by ≤90 days}`: the change becomes an experiment judged by that measure. Ledger rows and squad plans carry a `risk` badge (`low|medium|high`, `verifiable`, `reasons`) — show it; it decides nothing.
- **Count contracts**: send the same `contract` with every run of a task and count `contract_unmet` over the week, not one run. An agent can carry a default contract (`update_agent(turn_contract={…})`, the same five keys; `{}` removes it): where the server turns it on, chat turns without their own `contract` are recorded against it — responses are unchanged and a request's `contract` wins.
- **Evaluation sets** (organizations that turned evaluations on; opt-in scopes `evals:read` / `evals:manage`): cases with an input, what the answer must and must not contain, required and forbidden tools, the tool order, and fixed answers for read tools (write tools never run in an evaluation; holdout cases stay hidden). Running is two calls: the first answers 422 `eval_confirm_required` with an estimate and a `confirm_token`; send the same body with the token only after the user agreed to the amount. Run the same set before and after a change and compare. A skill's own `evals/` files become cases with `eval_import_skill_preview` (writes nothing, gives a `digest`) → `eval_import_skill` with that digest (409 `source_changed` = preview again). `set_eval_settings(run_after_publish={enabled, monthly_cap_usd})` runs the agent's set right after a draft is published, spending credits up to that monthly cap — ask the user first.
- **Which failure to add first** (2026-12-16): `eval_failure_suggestions(group="problem")` (`GET /evals/failures/suggestions?group=problem`) groups similar failed conversations by problem, most frequent first (`count`, `last_at`, up to five `session_ids`, `ledger_attempts` = earlier change attempts on the same problem). Add one with `eval_failure_add(set_id, session_id)` from that group. An answer without `groups` comes from a platform that does not group yet — say so.
- **Optimization loop**: an evaluation set with train, validation and holdout cases → estimate → the user agrees → start with the token → the result is a proposal (or a draft in drafts-first organizations) a person approves and applies on the web. Nothing is applied automatically; changing the set or the checker during a run makes that run invalid. `review_model` (a model of another family — 422 `review_model_same_family` otherwise) has the best candidates reviewed before a proposal; `set_agent_optimization(targets=["tool_agent"])` also allows agents attached as tools.
- **Try it in the shadow first**: a shadow run lets a candidate change run next to the live agent on the same scheduled inputs (direct-target schedules only; write tools are not run; estimate → token). Then a canary (organizations that allow it) answers a share of real conversations (1-50 %, each person stays on one side, no extra runs). Report `wins/losses/ties`, `sign_test_p` or `failure_rate` and `p_value` as they are; `too_few` means no decision yet. Promotion is always a person applying the proposal.
- **Lessons from conversations**: with run lessons on, the setting `conversation_signals` also learns from corrections people make in conversations (parts of the conversation go to the model that writes lessons; the same person and agent three times within 7 days; proposals only, marked "From conversations").
- **Growth surfaces** (off by default): an admin turns them on (`PUT /management/growth-ui`); then what a person's turn saved (memory, soul, wiki, notes, schedules) is recorded, the web answer shows a receipt with undo, and the person's own API (`/me/growth/items`, `/used`, `/summary`, `/timeline`, `/weekly`) reads and undoes it. 409 `changed_since`, `already_undone`, `not_undoable` — do not retry.
