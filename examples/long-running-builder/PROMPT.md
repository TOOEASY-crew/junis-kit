# How this example was made

Written on 2026-12-13 for junis-kit 0.2.0 in Claude Code with the kit's `junis`
skill, by Claude Opus 5.5 (`claude-opus-5-5`), from the skill's reference files.
No live organization was used. The prompt, exactly:

```text
Write a junis.squad/v1 example for a long-running build job. A planner writes
tasks with acceptance steps on a squad board with review required; a worker
does one task per scheduled session and pushes to a linked repository; a
separate reviewer runs the acceptance steps and rechecks one finished task at
random each run. Schedules with the board_has_work precondition, created off.
Follow long-running.md and squad-design.md pattern 8.
```

The model then wrote `squad.json` and the other files and checked them with
`junis lint` and `tests/squad-examples.test.mjs`.
