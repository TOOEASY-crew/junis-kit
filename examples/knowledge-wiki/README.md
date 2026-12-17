# Knowledge wiki built in parallel

> **Not run against a live organization yet.** The files pass the kit's offline checks
> (`tests/squad-examples.test.mjs`); see [VERIFIED.md](VERIFIED.md) for what that does and does not cover.

Given a subject ("our refund policy", "the onboarding process"), a planner
chooses up to 20 wiki pages, a writer per page drafts or extends it from your
source documents in parallel, and an indexer keeps the subject's index page in
step.

```
WikiBuilder (SEQUENTIAL_AGENT)
├── WikiPlanner   tools: wiki_list, wiki_search          output_key wiki_pages (JSON array)
├── WikiWriters   (PARALLEL_AGENT, For each over wiki_pages, 5 at a time)
│   └── WikiWriter  tools: wiki_read, wiki_search, wiki_create, wiki_append, agent_tool:WikiSourceDocs
└── WikiIndexer   tools: wiki_read, wiki_create, wiki_update
WikiSourceDocs (RAG_AGENT, used as a tool; one document store)
```

If the goal is answering questions over the documents rather than pages
people read and edit, use Knowledge instead (the skill's `knowledge.md`).

## Placeholders

| In `squad.json` | Put |
| --- | --- |
| `<YOUR_GEMINI_MODEL>` | A Gemini model from `list_llm_models`, for the RAG agent. |
| `<YOUR_DATASTORE_ID>` | The id of the document store with the source documents. |

## Install

1. Pick the organization (a throwaway one for a first try) and read its
   models with `list_llm_models`. Agents without a `model` get the platform's
   default model; add `"model"` to an agent in `squad.json` to choose another.
2. `squad_plan` with `document=@squad.json`. Fix every error and every
   `[structure:…]` warning, then plan again.
3. `squad_apply` with the same document and the plan's `plan_id`. Keep
   `receipt.apply_id`: `squad_rollback` takes the whole apply back.
4. Create the skill and give it to the agent: `create_skill` with the
   `name` and `description` from `skills/wiki-page-style/SKILL.md` and its body as
   `instruction`, then `assign_skill` to **WikiWriter**.
5. Attach the root under the organization's orchestrator
   (`add_sub_agent`, parent = orchestrator, child = **WikiBuilder**) and add one
   line to the orchestrator's route map with `patch_agent_instruction`:
   "Requests to build or extend wiki pages on a subject from our documents go to WikiBuilder."
6. Raise the orchestrator's `max_llm_calls` (default 300) to cover a full
   batch: 20 pages × up to 8 calls, plus the planner and the indexer, is about
   180; 300 leaves room. Lower `max_items` in `map_config` for smaller
   batches.

Only an owner or admin of the organization can run it: the wiki tools of
sub-agents work only for them.

## Cost

About 8 model calls per page plus 5 for the planner and the indexer: a batch
of 20 pages is up to about 170 calls.
