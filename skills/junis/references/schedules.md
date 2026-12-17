# Schedules

Read this when something should run by itself at set times, or once later.

## Contents

- What a schedule is
- Creating one
- The prompt
- Success rules
- Running only when there is work
- Running now
- Reading results
- Stopping a run
- Limits
- Changing and removing
- Reporting a new schedule

## What a schedule is

A schedule sends its `prompt`, headed by a line with the run time in Korea
time, to the organization's orchestrator (or to the agent named in its
metadata) at the set time, in a new session, acting as the person who created
the schedule. That person's connections and role apply. Billing follows the
organization's setting: the owner by default, or the creator when the
organization bills members.

## Creating one

```
create_schedule(
  name="weekly-review-report-0929",
  prompt="Run the weekly review report.",
  schedule_type="weekly",
  schedule_config={"time": "09:00", "weekdays": [0]},
  enabled=true,
  organization_id="<uuid>"
)
```

| `schedule_type` | `schedule_config` | Notes |
| --- | --- | --- |
| `once` | `{"run_at": "2026-10-01T09:00:00"}` | A future time. Without a zone it is read as Korea time. |
| `daily` | `{"time": "09:00"}` | |
| `weekly` | `{"time": "09:00", "weekdays": [0, 2, 4]}` | 0 is Monday, 6 is Sunday |
| `monthly` | `{"day": 1, "time": "09:00"}` | Months without that day are skipped |
| `every_minutes` | `{"interval": 30}` | 1 to 60; at least 10 for a schedule owned by a plain member |
| `every_hours` | `{"interval": 6}` | 1 to 24 |

- All times are Korea Standard Time (UTC+9). If the user is elsewhere, convert
  and state both times in the report.
- `schedule_config` is required even though the tool shows it as optional.
- There is no cron type.
- Names are unique in the organization: creating with a taken name answers
  400, and renaming to one fails with a plain server error (500) whose body
  does not say why. Add a suffix (project, date).
- An owner or admin can create from here. So can a plain member whose own
  key this is: the schedule runs as them. A member also creates and manages
  their own schedules at `https://junis.ai/team/task-planning`, or by asking
  the squad in chat (the orchestrator has tools for the person's own
  schedules).
- Defaults when the user gives none: daily at 09:00, weekly on Monday at
  09:00. Apply them and report them.
- For squads that call models heavily, no interval under ten minutes.

## The prompt

- Keep it short: which job to run. The logic belongs in the agents'
  instructions.
- Do not write dates into the prompt. The platform puts the run time at the
  top of the prompt by itself.
- Make sure the orchestrator's instruction routes this exact prompt to the
  right agent or pipeline. Patch the route map in the same change. Without a
  rule the prompt reaches whichever agent the orchestrator guesses.
- A run has no user to ask. The instructions along the route must not depend
  on questions being answered.

The schedule's `metadata` holds its run rules. `create_schedule` and
`update_schedule` take it as the `metadata` argument; when the tool's schema
has no such argument (an older hosted server), use the API:
`junis_api POST /management/schedules` (CLI:
`api POST /management/schedules --file schedule.json`) with `"metadata"` in
the body alongside `name`, `prompt`, `schedule_type`, `schedule_config`.

To run one agent directly without routing through the orchestrator, name it:
`"metadata": {"target_agent_id": "<agent uuid>"}`. The prompt then goes to
that agent, still headed by the run-time line. `"metadata": {"required_tools":
["<tool name>", …]}` requires a successful call of every listed tool (a direct
call, or one made inside an `execute_code` script; a call that returned an
error does not count): a run that misses one keeps the status `completed`, with `result.outcome =
"required_tool_missing"` and the missing names in
`result.completion_check.missing`. `"metadata": {"alert_webhook":
"{cred:NAME}"}` (or `{cred:private:NAME}`, a registered secret holding a
Slack-compatible webhook address; a plain address is ignored) makes the
platform POST a short text to that webhook after every run whose status is
not `completed` or whose outcome is not `success` (a run a person stopped,
outcome `stopped`, sends nothing). This is how an unattended
squad reports its own failures; put it on every schedule nobody watches, with
the secret in the user's checklist. Runs skipped for lack of work
(`skipped_no_work`) send nothing either. An update with `metadata` replaces
the whole object: read the schedule's `task_metadata` (`list_schedules`),
change the keys you mean to and send all of it back, or the keys you left
out are removed.

## Success rules

A schedule can state what a good run looks like. The platform then checks
every run and gives the verdict `contract_unmet` when a rule is broken.

- `required_tools` (top level of `metadata`, above): tools each run must call
  successfully. A successful call counts wherever it ran: made by the agent
  itself, inside an `execute_code` script, or inside an agent attached as a
  tool (`agent_tool:`).
- `contract` in `metadata`: `forbidden_tools` (a direct call counts even when
  it failed; inside a script or an agent attached as a tool only successful
  calls are seen; up to 20), `min_tool_calls` and `max_tool_calls` (0 to 1000),
  `must_include` and `must_not_include` (fixed text looked for in the final
  answer, case and spacing ignored; up to 10 of up to 200 characters each),
  `min_tool_calls_by_agent` (`{"<agent name>": n}`, up to 20 agents: tool
  calls each agent must make; a for-each item counts as
  `<step>_item_<n>`) and `min_map_successes` (items with a result, in each
  for-each step that ran; a run where no for-each step ran is not counted
  against it).
  `required_tools` inside `contract`, or a tool both required and forbidden,
  is refused with 400. An empty `contract` or `null` removes it.

"Set success rules for this schedule":

1. `get_schedule_contract_suggestion(schedule_id)`
   (`GET /management/schedules/<id>/contract-suggestion`) reads the
   schedule's successful runs of the last 30 days and needs at least 10;
   otherwise it answers `available: false` with
   `reason: not_enough_success_runs`: say how many there are and offer to
   look again later. `suggestion.required_tools` lists the tools every
   successful run called that are not required yet. `profile` shows ranges
   (tool calls, answer length, final agent) for reference only: they vary
   with the work and are not suggested as rules.
2. Show the user the suggestion and the ranges, with what each rule would
   catch; tools that send, create or post first. Nothing is saved yet.
3. Save only what the user picks, with the rest of `metadata` unchanged
   (`update_schedule(metadata=…)`).
4. Read the next run with `list_schedule_runs`:
   `result.completion_check.criteria` lists each rule as
   `{id, kind, target, passed, observed}`.

A rule that good runs also break (an exact tool count, text the answer words
differently each time) turns good runs into `contract_unmet`. Prefer
required tools and a fixed line the last agent always writes, such as
"Report sent".

## Running only when there is work

A schedule that starts workers of a squad board
([squad-design.md](squad-design.md), pattern 8) can skip a beat when the
board has nothing for them:
`"metadata": {"precondition": {"type": "board_has_work", "board": "<board name>", "work": "claimable"}}`.
`claimable` (for workers) means a task can be taken now; `active` (for a
reviewer) means any task is open, claimed or waiting for review. An archived
board has no work. Setting or changing this key needs an owner or admin key:
a member's key gets 400 "Only organization admins can set a run condition on
a schedule." whatever the board. A member can still save other changes to a
schedule that already has one (send the same value back) or remove it.

- A skipped beat calls no model and costs nothing. Its run has outcome
  `skipped_no_work` and a `session_id` starting with `skipped:` that has no
  messages; it sends no alert. Beats skipped one after another fold into one
  run row: `result.skipped_count` says how many ("Skipped ×N" in the web
  app), `result.first_skipped_at` when the first was, and the row's times
  are the latest. Count beats with `skipped_count`, not rows.
- When the board cannot be checked (it was removed, or the board feature is
  off) the beat runs as usual.
- Repeating schedules only. The board must already exist (its first task
  creates it); otherwise 400.
- Run Now and retries run whatever the board holds.

More run rules (owner or admin key, like `precondition`):

- `"precondition": {..., "when_empty": "disable", "disable_after": 3}` turns
  the schedule off after that many skipped beats in a row (default 1, up to
  100). It stays off until someone turns it back on; its `task_metadata`
  carries `disabled_reason: "board_empty"`.
- `"continue_while_work": {"max_runs": 5, "min_interval_s": 300}` (needs the
  board `precondition`): after a successful run, while the board still has
  work, the next run starts (at most `max_runs` in a chain, 1–10, at least
  `min_interval_s` apart, 60–3600). Each run is billed. The chain stops at a
  run that is not a success, an empty board, or a schedule that was edited or
  turned off. Chained runs have `result.chain_index` and `chain_of`.
- `"precondition": {"type": "knowledge_changed"}` runs only when the
  organization's Knowledge (entities and relations) changed since the last
  successful run (`result.precondition_checked_at`). It does not look at
  personal knowledge, and sees deletions only in organizations that record
  them. A schedule whose own agents write to the organization's Knowledge
  (approved agent notes, ingests, attribute updates) wakes itself almost every
  time — send those writes elsewhere (personal knowledge, the board, files),
  or use a plain repeating schedule.

A schedule the platform turned off has `task_metadata.disabled_reason`:
`inactive_30d` (no successful run in 30 days), `board_empty`,
`credit_exhausted`, `owner_inactive`, `creator_removed`. An organization that
saved an alert webhook (`set_org_notice_webhook`: an `https` address and the
name of an Org Key holding the signing secret) also gets a signed message
when that happens, when a scheduled run does not succeed, and when an app
connection stops working — ids, a state and a reason code, no conversation
content. After 10 failed deliveries in a row the webhook turns itself off
(`get_org_notice_webhook` shows `auto_disabled`); saving it again turns it
back on.

## Running now

`junis_api POST /management/schedules/<id>/run-now` starts a run at once and
spends credits like any run. The answer carries a queue `task_id`, not the
run; find the run in `/runs`. A paused schedule is not run although the call
answers success: enable it first. While a run of that schedule is active, or
one started in the last 30 seconds, it answers `already_running` with
`existing_run_id` instead of starting another.

An optional body `{"input": "<text, up to 16,000 characters>"}` gives this
run alone some material: it is attached after the prompt as data, not as
instructions, and the run keeps only its length and hash
(`result.run_input`). In an organization that asks before writes after
outside content (`untrusted_egress`), that input counts as outside content.
An `Idempotency-Key` header (up to 255 characters) makes a resend safe: the
same key and input within 24 hours returns the first answer with
`idempotent_replay: true` and starts nothing; the same key with other input
is 422, and 409 while the first request is still being handled.

### Started by another system (triggers)

`create_schedule_trigger(schedule_id)` gives a public address; another system
POSTs to it with a Standard Webhooks signature (`webhook-id`,
`webhook-timestamp`, `webhook-signature`) and the schedule runs once, billed
like Run Now. The request body (JSON or text, ≤16,000 characters) reaches the
agents as data. The secret (`whsec_…`) is in the create result only: hand it to
the user then and never write it into a file, log or summary. A turned-off
schedule answers 409; the same `webhook-id` within 24 hours gets the first
answer. `rotate_schedule_trigger` makes a new secret (the old one keeps working
for `grace_hours`, default 24), `delete_schedule_trigger` removes the address,
`list_schedule_triggers` shows counts and limits but never a secret.

When the event happens on the user's own computer (a file arrives, a build
ends), no secret is needed: with the computer connected (`npx junis`), run
`npx junis trigger <trigger_id> --event-id <name of this event> [--text "…"]`
there. It works for schedules that person created, from their device linked to
an agent of that team, on servers that turned device events on (otherwise exit
2, "cannot run that trigger"). The same `--event-id` never runs twice, so
retries are safe; exit 0 accepted, 3 refused (schedule off, already running),
4 try later.

Rotating replaces only the secret it was asked to replace: the tool sends the
trigger's current `secret_hint` (it reads it first when you pass none). If the
answer is `already_rotated: true`, the rotation already happened — a resend, a
replayed confirmation or someone else — and no new secret is in it: list the
triggers to see the current `secret_hint` and do not rotate again. Ask the user
before rotating; the sending system needs the new secret before the grace
period ends. A create carries its own idempotency key, so a resend inside the
same call cannot make a second trigger; if the answer says `created: true`
without a secret, the trigger exists and its secret was in the lost answer —
rotate it for a new one. A new create call is a new trigger: list the triggers
before creating again.

## Reading results

| Want | How |
| --- | --- |
| Did it run, when next | `list_schedules`: `last_run_at`, `run_count` (completed runs only), `next_run_at`, `enabled`. It returns at most 100; with a member's key, only the schedules that member created. One schedule: `junis_api GET /management/schedules/<id>` |
| Each run's session, status and verdict | `list_schedule_runs(schedule_id)` (or `junis_api GET /management/schedules/<id>/runs`), newest first. Filters: `status` (`pending`, `running`, `completed`, `timeout`, `failed`), `limit` (up to 200), `offset` |
| What it produced | The run's `session_id` → `get_session_messages` |
| Which tools the run called, and which failed or were blocked | `list_tool_calls(agent=<name>, days=1)` (names, status ok / error / blocked, duration; never argument values), `tool_call_summary(days)` for the organization. Kept 90 days. A "tool not available" answer, a blocked write or a connection that silently was not there shows here first |
| Why it stopped running | `task_metadata.disabled_reason` in `list_schedules`: `credit_exhausted` (the payer adds credits and you enable it again), `owner_inactive` (the creator's account is gone or suspended; recreate the schedule as another owner or admin). A schedule with no successful run and no edit for 30 days is also switched off, without a reason |

A run marked `completed` only means nothing crashed. Each run's
`result.outcome` is the platform's own verdict; start a diagnosis from it (a
failed run may have no result; read `error_message`).

| `result.outcome` | Meaning |
| --- | --- |
| `success` | No known fault |
| `empty_output` | The final answer was empty |
| `subagent_empty` | An agent with an `output_key` wrote nothing |
| `transfer_bounce` | An agent handed the work straight back without doing it |
| `tool_call_leaked` | A tool call was written out as text instead of run |
| `mcp_dropped` | An MCP connection failed; the agent ran without its tools |
| `loop_guard_truncated` | A loop was cut off and produced nothing else |
| `loop_incomplete` | The loop's last report says items remain (`K<N`); the loop ended before the work did |
| `confirmation_required` | A tool on the agent's confirmation list was needed, and a scheduled run has nobody to approve it, so it was not run. Take the tool off the list (`set_agent_confirmation_tools`) or have the squad prepare instead of act ([improving.md](improving.md)). An action whose risk is `confirm` behaves the same way and cannot be taken off a list: an unattended squad needs actions a person approved with risk `auto` ([actions.md](actions.md)) |
| `required_tool_missing` | A tool in `metadata.required_tools` never succeeded (see above) |
| `contract_unmet` | A rule of `metadata.contract` was broken; `result.completion_check.criteria` says which, with `target` and `observed` ("Success rules") |
| `skipped_no_work` | The precondition found no work on the board: no model call, no cost, no messages. Consecutive skipped beats share one row (`result.skipped_count`). Not a fault ("Running only when there is work") |
| `transient_error_only`, `transient_error_present` | A temporary provider error was the whole answer, or part of it |
| `model_error_present` | A model error message is part of the answer, or a model declined a step (the answer then contains "The model declined this request") |
| `truncated` | An error ended the run after part of an answer (run status `timeout`); the partial answer is kept and `error_message` says why. A run cut at the 5-hour limit is `failed` instead |
| `failed` | The run failed; read `error_message` |
| `stopped` | A person stopped the run (`cancel_run`, Stop in the app). The status stays `completed` and the partial answer is kept; it is not retried, sends no alert and is left out of "Lessons from runs" |

A run the platform reclaimed after a long stall with no activity also has
status `timeout`; its `error_message` starts with `[STALE_CLEANUP] Stalled`,
and it may have no answer at all. A run whose server was replaced mid-way is
closed as `failed` with `[POD_LOST]` at the start of `error_message`; the
next trigger runs normally.

The platform can also learn from runs: with "Lessons from runs" switched on
for the organization (an owner or admin, `https://junis.ai/admin/dashboard` →
Settings; off by default and not reachable through the API), repeated failing
outcomes are collected nightly and turned into instruction proposals that a
person reviews at `https://junis.ai/team/agent-proposals`. Nothing is applied
by itself, and the owner pays for the model call. Mention it when a squad
runs unattended.

`result.evidence.input_injection.<agent>.empty` lists the placeholders
(`{key}` or `{key?}`) that reached that agent empty: the hand-over that failed
([handoff.md](handoff.md)). `result.evidence.agents_dropped` lists sub-agents
that could not be built, so the run went on without them; the parent's
`get_agent_effective_config` shows them under `unresolved_children`. A run
with `process_deviation` succeeded but skipped a tool that every successful
run of the last 30 days called: worth a look, not a verdict.

Completed runs regularly turn out not to have done their job: a hand-over with
empty text so nothing was sent, a connection that silently was not there, an
answer cut off. So:

- Have the last agent end with verifiable facts: the link of what was posted,
  the name of the file written, the number of rows saved.
- Do not put the smallest model at the end of a scheduled pipeline.
- After creating a schedule, check its first real run and report what you
  found.

## Stopping a run

Scheduled runs stream when the orchestrator's `streaming_enabled` is on (the
default), so they can be stopped within a second; with it off, cancel stops
the run after the step in progress, like `junis_run`
([running.md](running.md)):
`junis_api POST /sessions/<session_id>/cancel` with the run's `session_id`.
The run then ends with status `completed` and `result.outcome = stopped`
(what it wrote up to the stop is kept); it counts as a run, is not retried,
and sends no alert.
It works only with the key of the person the run acts as (the schedule's
creator), and only while the session is processing; otherwise it answers 409
`not_processing`. The platform bills up to the cut. Once a status check past
two hours has marked the session `timed_out`, cancel also answers 409, though
the run can go on. To stop future runs, pause the schedule.

## Limits

| Limit | Value |
| --- | --- |
| Longest run | 5 hours |
| Overlap | One run per schedule at a time; a trigger during a run is skipped |
| Plain members | 200 running schedules each and at least 10 minutes between runs (the organization can change both in Team settings, but not below 10 minutes). Checked when creating, when changing the timing and when switching a paused schedule back on; over the limit the call answers 400 with the reason. Owners and admins have no limit in the web app and through the API; when the squad creates a schedule for them in chat, the default limits (200, 10 minutes) apply to them too. |
| Session | New for each run by default, so earlier runs are not remembered unless results were saved to the wiki, a document store or files. Through the API, `session_config: {"use_existing_session": true, "session_id": "<a session of the creator>"}` continues one session instead; every run then pays for the growing history. |

## Changing and removing

| Job | Tool |
| --- | --- |
| Pause or resume | `toggle_schedule(schedule_id, enabled)`; `enabled` is required |
| Change time or prompt | `update_schedule` with only the fields to change |
| Remove | `delete_schedule` |

Members can see and change only schedules they created. Owners and admins can
change all.

## Reporting a new schedule

Tell the user: what runs, when (Korea time and their own), who pays, where
results appear, where failures are reported (`alert_webhook`, or nowhere),
and what they must still connect for it to work. Schedules run without anyone
watching, so anything missing fails silently until someone looks.


## Budgets and unattended approvals (2026-12-14)

- `metadata.max_cost_usd` (0.05-10,000) stops a scheduled run before its next model call once it has used that many USD of credits; the run ends as `budget_stopped` and is not retried. `update_schedule` replaces the whole metadata: read it first and keep the other keys.
- With the organization setting `unattended_approvals` on (`PUT /management/tool-safety/unattended-approvals {enabled}`), a scheduled run that stops at a tool needing a person's OK leaves a request the run's owner can approve later on the web (Approvals); approving runs nothing until they continue the conversation. Destructive, device and repo_push tools are never offered.
