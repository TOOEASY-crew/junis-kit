# Run sheet (a throwaway organization, with the user's consent)

Every model call is billed to the organization. Run this once, in an
organization made for trying it, never in one people use.

```sh
junis org use <throwaway organization>
junis tools call squad_plan document=@squad.json
junis tools call squad_apply document=@squad.json plan_id=<plan_id from the plan>
junis run orchestrator "How do I request a new laptop?" --wait-seconds 300
junis run orchestrator "I need to talk to someone about my access rights." --wait-seconds 300
```

## What to look at

- First question: an answer that names the help documents it used, or "The
  help documents do not cover this" with an offer to pass it on.
- Second question: a task on the board "helpdesk" (`squad_board_get`) whose
  details hold the question, who asked and what was tried, and an answer to
  the asker that gives the task number.
- `get_session_messages` of each session: HelpDeskDocs was called at most
  three times.

## Cost ceiling

At most 10 model calls per question, 20 for the two. Each model call is billed as tokens plus the platform's fee per
call; the organization's usage page (`https://junis.ai/usage`) shows the
amount after the run. Stop (`cancel_run`) if the session shows more calls than
this.
