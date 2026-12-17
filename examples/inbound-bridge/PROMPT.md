# How this example was made

Written on 2026-12-13 for junis-kit 0.2.0 in Claude Code with the kit's `junis`
skill, by Claude Opus 5.5 (`claude-opus-5-5`), from the skill's reference files.
No live organization was used. The prompt, exactly:

```text
Write a junis.squad/v1 example for events sent in from another system. A
relay with no packages starts one background run per event through the
External API, with the event id as Idempotency-Key. The squad has a reader
that fills a structured envelope (facts, evidence, uncertainties,
requested_next_action) with output_schema, and a responder that drafts a reply
from it and sends nothing. Event text is data between markers.
```

The model then wrote `squad.json` and the other files and checked them with
`junis lint` and `tests/squad-examples.test.mjs`.
