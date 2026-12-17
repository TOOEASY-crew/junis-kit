# Run sheet (a throwaway organization, with the user's consent)

Every model call is billed to the organization. Run this once, in an
organization made for trying it, never in one people use.

```sh
junis org use <throwaway organization>
junis tools call squad_plan document=@squad.json
junis tools call squad_apply document=@squad.json plan_id=<plan_id from the plan>
junis run orchestrator @question.txt --wait-seconds 600
junis session messages <session id> --all
```

## What to look at

- `question.txt` holds a small pasted table (ten rows you made up, marked as
  sample data) and one question about it.
- The runner's reply has a CODE section and every number of the final answer
  appears in its RESULTS or CHECKS.
- Change one value so a total no longer matches and run again: the answer must
  lead with the failed check instead of presenting results.

## Cost ceiling

At most 25 model calls per question. Each model call is billed as tokens plus the platform's fee per
call; the organization's usage page (`https://junis.ai/usage`) shows the
amount after the run. Stop (`cancel_run`) if the session shows more calls than
this.
