# Run sheet (a throwaway organization, with the user's consent)

Every model call is billed to the organization. Run this once, in an
organization made for trying it, never in one people use.

```sh
junis org use <throwaway organization>
junis tools call squad_plan document=@squad.json
junis tools call squad_apply document=@squad.json plan_id=<plan_id from the plan>
junis run orchestrator "Plan this build job: a static page that lists three sample products from a JSON file, in the linked test repository." --wait-seconds 600
junis run orchestrator "Work on the build." --wait-seconds 900
```

## What to look at

- After the plan: `squad_board_get` for board "build" shows a setup task first
  and tasks with numbered acceptance steps.
- After one worker session: exactly one task moved to review, its result names
  a commit and the output of each step.
- Then "Review the build.": the task passes or fails with notes naming the
  step, and one done task (if any) was rechecked.
- Leave the schedules off for this check.

## Cost ceiling

At most 60 model calls per worker session and 30 per review. Each model call is billed as tokens plus the platform's fee per
call; the organization's usage page (`https://junis.ai/usage`) shows the
amount after the run. Stop (`cancel_run`) if the session shows more calls than
this.
