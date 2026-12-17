# Run sheet (a throwaway organization, with the user's consent)

Every model call is billed to the organization. Run this once, in an
organization made for trying it, never in one people use.

```sh
junis org use <throwaway organization>
junis tools call squad_plan document=@squad.json
junis tools call squad_apply document=@squad.json plan_id=<plan_id from the plan>
junis run orchestrator "Daily brief: battery recycling, EU AI rules" --wait-seconds 600
junis session messages <session id> --tail 2
```

## What to look at

- A brief of at most one page per the format, every item with a publisher,
  and a Sources section whose links match the items.
- A topic with nothing new says so; a failed search says "search failed".
- `get_session_messages`: at most two searches per topic.

## Cost ceiling

At most 16 model calls per brief. Each model call is billed as tokens plus the platform's fee per
call; the organization's usage page (`https://junis.ai/usage`) shows the
amount after the run. Stop (`cancel_run`) if the session shows more calls than
this.
