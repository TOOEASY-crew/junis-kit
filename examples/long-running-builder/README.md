# Long-running builder with a separate reviewer

> **Not run against a live organization yet.** The files pass the kit's offline checks
> (`tests/squad-examples.test.mjs`); see [VERIFIED.md](VERIFIED.md) for what that does and does not cover.

A job too large for one session (build a small service, migrate a set of
pages) is split into tasks on the squad board. A worker does one task per
session, on a schedule, and pushes to your repository; a reviewer that is not
the worker runs each task's acceptance steps and rechecks one finished task at
random every time.

```
Builder (LLM_AGENT, routes)
├── BuilderPlanner   tools: board_read, board_add_task, board_post_note
├── BuilderWorker    tools: sandbox, board_read, board_claim_task, board_complete_task, board_post_note
└── BuilderReviewer  tools: sandbox, board_read, board_review_task, board_add_task, board_post_note
Board "build" (review required) · schedules for the worker and the reviewer, created off
```

The worker and the reviewer carry the sandbox group (sixteen tools) on top of
the board tools; that is above the usual fifteen, accepted here because the
sandbox is their whole job.

## Placeholders

| In the files | Put |
| --- | --- |
| `<YOUR_BUILD_GOAL>` (`board.json`) | What must be finished, in one or two sentences. |
| `<YOUR_BUILDERWORKER_AGENT_ID>` (`schedule.json`) | The id of BuilderWorker after the apply (`get_agent` or `list_agents`). |
| `<YOUR_BUILDERREVIEWER_AGENT_ID>` (`schedule.json`) | The id of BuilderReviewer after the apply. |

## Install

1. Pick the organization (a throwaway one for a first try) and read its
   models with `list_llm_models`. Agents without a `model` get the platform's
   default model; add `"model"` to an agent in `squad.json` to choose another.
2. `squad_plan` with `document=@squad.json`. Fix every error and every
   `[structure:…]` warning, then plan again.
3. `squad_apply` with the same document and the plan's `plan_id`. Keep
   `receipt.apply_id`: `squad_rollback` takes the whole apply back.
4. Create the board from `board.json` (`squad_board_save`, review required).
5. Create the skill and give it to the agent: `create_skill` with the
   `name` and `description` from `skills/build-session/SKILL.md` and its body as
   `instruction`, then `assign_skill` to **BuilderWorker**.
6. Link the repository to BuilderWorker and BuilderReviewer: a GitHub MCP
   platform (`link_agent_mcp`) or OAuth app (`link_agent_composio`), never a
   token in the sandbox. Give the reviewer read access only.
7. Attach the root under the organization's orchestrator
   (`add_sub_agent`, parent = orchestrator, child = **Builder**) and add one
   line to the orchestrator's route map with `patch_agent_instruction`:
   "Requests about the long build job (plan it, work on it, review it, how is it going) go to Builder."
8. Ask the orchestrator to plan the job, read the board, and only then create
   the two schedules from `schedule.json` (`create_schedule`; they are created
   off). Switch them on with `toggle_schedule` once a first manual "Work on
   the build" and "Review the build" look right.

## Cost

A worker session is usually 15 to 60 model calls; the reviewer's about half.
With both schedules every two hours and work on the board, that is up to
twelve sessions each a day. The precondition skips a beat with nothing to do
at no cost. Tell the user the daily ceiling before switching the schedules on.
