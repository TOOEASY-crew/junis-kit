# Inbound bridge: events from another system, once each

> **Not run against a live organization yet.** The files pass the kit's offline checks
> (`tests/squad-examples.test.mjs`); see [VERIFIED.md](VERIFIED.md) for what that does and does not cover.

Another system (a form, a ticket tool, a payment service) sends an event; a
small relay you run starts one background run per event, with the event's id
as the `Idempotency-Key`, so a redelivered event does not start a second,
billed run. The squad records the facts in a fixed envelope and drafts a
response for a person to send. It sends nothing itself.

```
InboundTriage (SEQUENTIAL_AGENT)
├── InboundReader     output_schema: facts, evidence, uncertainties, requested_next_action
│                     output_key inbound_facts
└── InboundResponder  output_key inbound_reply (draft only)
relay.mjs  (yours to run: event in → POST /api/external/v1/chat/completions, background)
```

The envelope keeps facts from being lost or invented between the two steps:
the responder may use only `facts`, must carry `uncertainties` as questions,
and treats `requested_next_action` as a suggestion.

## Placeholders

None in the squad. The relay reads `JUNIS_API_KEY` (an organization key with
`orchestrator:invoke`, kept in your secret store) from its environment.

## Install

1. Pick the organization (a throwaway one for a first try) and read its
   models with `list_llm_models`. Agents without a `model` get the platform's
   default model; add `"model"` to an agent in `squad.json` to choose another.
2. `squad_plan` with `document=@squad.json`. Fix every error and every
   `[structure:…]` warning, then plan again.
3. `squad_apply` with the same document and the plan's `plan_id`. Keep
   `receipt.apply_id`: `squad_rollback` takes the whole apply back.
4. Create the skill and give it to the agent: `create_skill` with the
   `name` and `description` from `skills/event-envelope/SKILL.md` and its body as
   `instruction`, then `assign_skill` to **InboundReader**.
5. Attach the root under the organization's orchestrator
   (`add_sub_agent`, parent = orchestrator, child = **InboundTriage**) and add one
   line to the orchestrator's route map with `patch_agent_instruction`:
   "A message that starts with 'Inbound event:' goes to InboundTriage unchanged."
6. Run `relay.mjs` where your system can reach it (a serverless function, a
   small service). It needs Node 18 or later and no packages. Read each run
   later with `session status` / `session messages` and the `session_id` the
   relay prints.

## Cost

About 3 to 5 model calls per event.
