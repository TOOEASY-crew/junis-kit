---
name: build-session
description: One work session on a long build job with the squad board as the record.
---

# One build session

1. Read the board's latest notes. When the notes and the repository disagree,
   the repository history is right.
2. Claim the next task. Empty board: stop. Nothing claimable: report the
   counts and stop.
3. Set up from nothing using the setup task's steps; do not rely on anything
   left from an earlier session.
4. Check that the most recently finished task still passes its first
   acceptance step; if not, post a note before starting.
5. Do the one task. Run each acceptance step and keep its output.
6. Commit with a message that names the task number. Push.
7. Complete the task with the output of every step, or release it with a note
   saying exactly where it stands.
8. Leave nothing uncommitted. Never write a secret anywhere.
