# How this example was made

Written on 2026-12-13 for junis-kit 0.2.0 in Claude Code with the kit's `junis`
skill, by Claude Opus 5.5 (`claude-opus-5-5`), from the skill's reference files.
No live organization was used. The prompt, exactly:

```text
Write a junis.squad/v1 example for a data analyst. The person gives a table
(a link or pasted) and a question. Plan the analysis, run it as code in the
sandbox, and have a separate reviewer check that every number comes from the
code's printed output and that the plan's checks passed. Give the planner an
advisor for method questions with a call limit. Pass large results as files
under shared/.
```

The model then wrote `squad.json` and the other files and checked them with
`junis lint` and `tests/squad-examples.test.mjs`.
