# Passing results between agents

One-line rule: the result of the step right before is in the history automatically; anything earlier, a parallel sibling, or a fixed placement needs `{key}`.

- An agent that writes a result for others sets `output_key`. The next agents read it as `{key}` in their instruction.
- With `include_contents='none'` the agent sees only its instruction and the current turn, so earlier results reach it only through `{key}`.
- A loop with a single child already sees its own previous iteration in the history; `{own_key?}` repeats it.
- A loop with two children, a result from two steps back, or a step after a ParallelAgent needs `{key}`.
- The first iteration and optional paths use `{key?}`, because the key may not exist yet.
