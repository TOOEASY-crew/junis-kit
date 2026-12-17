# How this example was made

Written on 2026-12-13 for junis-kit 0.2.0 in Claude Code with the kit's `junis`
skill, by Claude Opus 5.5 (`claude-opus-5-5`), from the skill's reference files.
No live organization was used. The prompt, exactly:

```text
Write a junis.squad/v1 example that builds wiki pages on a subject from a
document store. A planner lists the pages as a JSON array, a For each step
writes one page per item in parallel (create, or append to an existing page,
never replace), and an indexer that runs alone updates the index page. Writers
get only wiki and read tools. Follow squad-design.md (wiki fan-out) and the
For each rules.
```

The model then wrote `squad.json` and the other files and checked them with
`junis lint` and `tests/squad-examples.test.mjs`.
