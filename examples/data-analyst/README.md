# Data analyst that shows its work

> **Not run against a live organization yet.** The files pass the kit's offline checks
> (`tests/squad-examples.test.mjs`); see [VERIFIED.md](VERIFIED.md) for what that does and does not cover.

A question about a table ("which region grew fastest last quarter?") is
planned, run as Python in the sandbox, and checked: every number in the answer
comes from code that ran, and the plan's checks (row counts, totals) must pass
before an answer is given.

```
DataAnalyst (SEQUENTIAL_AGENT)
├── AnalysisPlanner   tools: agent_tool:AnalysisAdvisor   output_key analysis_plan
├── AnalysisRunner    tools: sandbox                       output_key analysis_result
└── AnalysisReviewer  reads {analysis_plan?}              output_key analysis_report
AnalysisAdvisor (used as a tool, at most twice per request; no tools)
```

The runner saves its tables under `shared/` in the session's sandbox, where
any agent of the same conversation can read them.

## Placeholders

None. The data comes with the request: a link the sandbox can download, or a
table pasted into the message.

## Install

1. Pick the organization (a throwaway one for a first try) and read its
   models with `list_llm_models`. Agents without a `model` get the platform's
   default model; add `"model"` to an agent in `squad.json` to choose another.
2. `squad_plan` with `document=@squad.json`. Fix every error and every
   `[structure:…]` warning, then plan again.
3. `squad_apply` with the same document and the plan's `plan_id`. Keep
   `receipt.apply_id`: `squad_rollback` takes the whole apply back.
4. Create the skill and give it to the agent: `create_skill` with the
   `name` and `description` from `skills/analysis-checks/SKILL.md` and its body as
   `instruction`, then `assign_skill` to **AnalysisRunner**.
5. Attach the root under the organization's orchestrator
   (`add_sub_agent`, parent = orchestrator, child = **DataAnalyst**) and add one
   line to the orchestrator's route map with `patch_agent_instruction`:
   "Questions that need numbers computed from a table the person provides go to DataAnalyst."

Code runs only where the organization has the sandbox available. The advisor
works best on a model from a different family than the planner: set its
`model` from `list_llm_models`.

## Cost

One question is usually 8 to 20 model calls; the runner's code attempts are
most of them.
