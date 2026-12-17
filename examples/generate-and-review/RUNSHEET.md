# Run sheet (a throwaway organization, with the user's consent)

Every model call is billed to the organization. Run this once, in an
organization made for trying it, never in one people use.

```sh
junis org use <throwaway organization>
junis tools call squad_plan document=@squad.json
junis tools call squad_apply document=@squad.json plan_id=<plan_id from the plan>
junis run orchestrator "Write a launch announcement of at most 80 words for a made-up app called Quillfern that sorts receipts; mention it is free for the first month." --wait-seconds 600
junis session messages <session id> --all
```

## What to look at

- DraftBrief lists the 80-word limit and the free-month fact as requirements.
- The loop stops early with `exit_loop` ("passed: …") or after three rounds.
- The final answer is the draft and one review line; the draft has no
  invented launch date (it stays a placeholder such as [launch date]).

## Cost ceiling

At most 10 model calls. Each model call is billed as tokens plus the platform's fee per
call; the organization's usage page (`https://junis.ai/usage`) shows the
amount after the run. Stop (`cancel_run`) if the session shows more calls than
this.
