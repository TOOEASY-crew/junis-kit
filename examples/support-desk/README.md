# Internal help desk with a hand-over to a person

> **Not run against a live organization yet.** The files pass the kit's offline checks
> (`tests/squad-examples.test.mjs`); see [VERIFIED.md](VERIFIED.md) for what that does and does not cover.

Teammates ask questions in the web chat or in Slack. The help desk answers
from your help documents and, for anything the documents do not cover or that
needs a person, writes the question up as a task on the squad board for a
teammate to pick up.

```
HelpDesk (LLM_AGENT, routes)
├── HelpDeskAnswerer    tools: agent_tool:HelpDeskDocs
└── HelpDeskEscalation  tools: board_read, board_add_task   (board "helpdesk")
HelpDeskDocs (RAG_AGENT, used as a tool; one document store)
```

## Placeholders

| In `squad.json` | Put |
| --- | --- |
| `<YOUR_GEMINI_MODEL>` | A Gemini model from `list_llm_models`. A RAG agent retrieves nothing on other models. |
| `<YOUR_DATASTORE_ID>` | The id of the document store with your help documents (`create_datastore`, then `upload_rag_document`). |

## Install

1. Pick the organization (a throwaway one for a first try) and read its
   models with `list_llm_models`. Agents without a `model` get the platform's
   default model; add `"model"` to an agent in `squad.json` to choose another.
2. `squad_plan` with `document=@squad.json`. Fix every error and every
   `[structure:…]` warning, then plan again.
3. `squad_apply` with the same document and the plan's `plan_id`. Keep
   `receipt.apply_id`: `squad_rollback` takes the whole apply back.
4. Create the board from `board.json`: `squad_board_save` with its `board`,
   `goal` and `require_review`.
5. Create the skill and give it to the agent: `create_skill` with the
   `name` and `description` from `skills/helpdesk-escalation/SKILL.md` and its body as
   `instruction`, then `assign_skill` to **HelpDeskEscalation**.
6. Attach the root under the organization's orchestrator
   (`add_sub_agent`, parent = orchestrator, child = **HelpDesk**) and add one
   line to the orchestrator's route map with `patch_agent_instruction`:
   "Questions about how we work, tools, policies or a request for help from the team go to HelpDesk."

Who can use it: members of the organization. The board tools work only in
runs of members, so this example is not for a public website widget.

## Cost

One question is usually 4 to 8 model calls (orchestrator, router, answerer,
one to three searches).
