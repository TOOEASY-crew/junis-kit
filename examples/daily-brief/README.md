# Daily brief with a call budget

> **Not run against a live organization yet.** The files pass the kit's offline checks
> (`tests/squad-examples.test.mjs`); see [VERIFIED.md](VERIFIED.md) for what that does and does not cover.

Every morning a collector searches the web for news on your topics and a
writer turns it into a one-page brief with sources. The budget is set in
calls: the schedule's success rule allows at most 12 tool calls per run, and
the orchestrator's `max_llm_calls` caps the model calls.

```
DailyBrief (SEQUENTIAL_AGENT)
├── BriefCollector  tools: openai_web_search   output_key brief_findings
└── BriefWriter     no tools                   output_key daily_brief
Schedule "daily-brief" (07:30 Korea time, created off)
```

## Placeholders

| In `schedule.json` | Put |
| --- | --- |
| `<YOUR_TOPICS>` | Two to five topics, comma separated ("battery recycling, EU AI rules"). |

## Install

1. Pick the organization (a throwaway one for a first try) and read its
   models with `list_llm_models`. Agents without a `model` get the platform's
   default model; add `"model"` to an agent in `squad.json` to choose another.
2. `squad_plan` with `document=@squad.json`. Fix every error and every
   `[structure:…]` warning, then plan again.
3. `squad_apply` with the same document and the plan's `plan_id`. Keep
   `receipt.apply_id`: `squad_rollback` takes the whole apply back.
4. Create the skill and give it to the agent: `create_skill` with the
   `name` and `description` from `skills/brief-format/SKILL.md` and its body as
   `instruction`, then `assign_skill` to **BriefWriter**.
5. Attach the root under the organization's orchestrator
   (`add_sub_agent`, parent = orchestrator, child = **DailyBrief**) and add one
   line to the orchestrator's route map with `patch_agent_instruction`:
   "A message that starts with 'Daily brief:' goes to DailyBrief, with the topics after the colon."
6. Run it once by hand ("Daily brief: <topics>"), then create the schedule
   from `schedule.json` (`create_schedule`, created off) and switch it on with
   `toggle_schedule`. Times are Korea time.
7. Optional: to get the brief in a channel, link an app to BriefWriter
   (`link_agent_composio`, only the tool that posts) and add one line to its
   instruction. Without it, the brief is in the run's session
   (`list_schedule_runs`).

## Cost

Usually 6 to 15 model calls per brief; the success rule fails a run that
makes more than 12 tool calls (`contract_unmet`), so a runaway search shows up
in the run's outcome.
