# How this example was made

Written on 2026-12-13 for junis-kit 0.2.0 in Claude Code with the kit's `junis`
skill, by Claude Opus 5.5 (`claude-opus-5-5`), from the skill's reference files.
No live organization was used. The prompt, exactly:

```text
Write a junis.squad/v1 example for an internal help desk. Teammates ask how-to
and policy questions. Answer only from our help documents (one RAG store). When
the documents do not cover a question, or the person asks for a human, record
the question on a squad board for a teammate and tell the asker a person will
follow up. No connections to outside services. Follow the kit's reference files
for routing, hand-over and RAG agents.
```

The model then wrote `squad.json` and the other files and checked them with
`junis lint` and `tests/squad-examples.test.mjs`.
