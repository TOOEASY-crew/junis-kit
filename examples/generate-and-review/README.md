# Generate and review against a rubric

> **Not run against a live organization yet.** The files pass the kit's offline checks
> (`tests/squad-examples.test.mjs`); see [VERIFIED.md](VERIFIED.md) for what that does and does not cover.

A short text (an announcement, a product description, a reply template) is
drafted, checked against the brief's numbered requirements, and revised until
it passes or three rounds are used. The reviewer only judges; it ends the loop
with `exit_loop` when every requirement passes.

```
DraftAndReview (SEQUENTIAL_AGENT)
├── DraftBrief      output_key draft_brief
├── DraftLoop       (LOOP_AGENT, max_iterations 3)
│   ├── Drafter        reads {draft_brief?}, {draft?}, {review_feedback?}   output_key draft
│   └── DraftReviewer  tools: exit_loop   reads {draft_brief?}            output_key review_feedback
└── DraftFinal      reads {draft?}, {review_feedback?}                  output_key draft_final
```

The loop has two children, so each reads the brief and the other's latest
output through `{key?}`; only the immediately previous message arrives on its
own. A brief step before the loop keeps the request available in every round.

## Placeholders

None.

## Install

1. Pick the organization (a throwaway one for a first try) and read its
   models with `list_llm_models`. Agents without a `model` get the platform's
   default model; add `"model"` to an agent in `squad.json` to choose another.
2. `squad_plan` with `document=@squad.json`. Fix every error and every
   `[structure:…]` warning, then plan again.
3. `squad_apply` with the same document and the plan's `plan_id`. Keep
   `receipt.apply_id`: `squad_rollback` takes the whole apply back.
4. Create the skill and give it to the agent: `create_skill` with the
   `name` and `description` from `skills/review-rubric/SKILL.md` and its body as
   `instruction`, then `assign_skill` to **DraftReviewer**.
5. Attach the root under the organization's orchestrator
   (`add_sub_agent`, parent = orchestrator, child = **DraftAndReview**) and add one
   line to the orchestrator's route map with `patch_agent_instruction`:
   "Requests to write a short text to a brief (announcement, description, template) go to DraftAndReview."
6. Give DraftReviewer a model from a different family than Drafter
   (`list_llm_models`, then `"model"` in `squad.json` and plan again).

## Cost

5 to 9 model calls per request (one to three rounds of two calls, plus the
brief and the final step).
