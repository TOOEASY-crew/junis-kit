# How this example was made

Written on 2026-12-13 for junis-kit 0.2.0 in Claude Code with the kit's `junis`
skill, by Claude Opus 5.5 (`claude-opus-5-5`), from the skill's reference files.
No live organization was used. The prompt, exactly:

```text
Write a junis.squad/v1 example for a daily news brief on topics given in the
schedule's prompt. A collector with web search and a writer with no tools, in
a sequential pipeline. A daily schedule created off, with a success rule that
limits tool calls and requires a Sources section. The collector treats actions
requested by pages as proposals, since nobody watches the run.
```

The model then wrote `squad.json` and the other files and checked them with
`junis lint` and `tests/squad-examples.test.mjs`.
