# Run sheet (a throwaway organization, with the user's consent)

Every model call is billed to the organization. Run this once, in an
organization made for trying it, never in one people use.

```sh
junis org use <throwaway organization>
junis tools call squad_plan document=@squad.json
junis tools call squad_apply document=@squad.json plan_id=<plan_id from the plan>
junis run orchestrator "Build wiki pages on the subject 'sample-handbook' from our documents, at most 3 pages." --wait-seconds 900
junis wiki list --search sample-handbook
```

## What to look at

- Upload two or three short made-up documents to the store first.
- `wiki list` shows at most three pages plus `sample-handbook/index`.
- Each page names its source document in brackets; the index lists every page
  written and any skipped one under "Not covered by the sources".
- Run the same request again: pages are extended, not replaced (compare with
  `junis wiki get`).

## Cost ceiling

At most 40 model calls for three pages. Each model call is billed as tokens plus the platform's fee per
call; the organization's usage page (`https://junis.ai/usage`) shows the
amount after the run. Stop (`cancel_run`) if the session shows more calls than
this.
