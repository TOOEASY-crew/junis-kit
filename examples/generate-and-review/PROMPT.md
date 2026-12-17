# How this example was made

Written on 2026-12-13 for junis-kit 0.2.0 in Claude Code with the kit's `junis`
skill, by Claude Opus 5.5 (`claude-opus-5-5`), from the skill's reference files.
No live organization was used. The prompt, exactly:

```text
Write a junis.squad/v1 example for generate-and-review. A brief step turns the
request into numbered, checkable requirements; a loop of at most three rounds
has a drafter and a reviewer that calls exit_loop when all requirements pass;
a final step returns the last draft and whether it passed. Follow the loop and
two-child loop rules in handoff.md and squad-design.md pattern 5.
```

The model then wrote `squad.json` and the other files and checked them with
`junis lint` and `tests/squad-examples.test.mjs`.
