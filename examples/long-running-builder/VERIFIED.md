# Verification record

Status: **Not run against a live organization yet.**

## Checked without a live organization (2026-12-13, kit 0.2.0)

- `tests/squad-examples.test.mjs`: the document has the `junis.squad/v1`
  shape, names are unique, every `sub_agents` entry and every
  `agent_tool:<name>` resolves inside the document, agent types are valid,
  every instruction passes the brace check (`lintInstruction`) with this
  document's `output_key` values, every tool named is a documented agent tool,
  no secret, UUID or customer name appears, every `<YOUR_…>` placeholder is
  explained in the README, and schedules are created switched off.

This proves the files are well formed. It does not prove the squad answers
well: only a live run does.

## Live runs

None yet. After following [RUNSHEET.md](RUNSHEET.md) in a throwaway
organization, add one entry per run: date, kit version, the input, what came
back (shortened), how many model calls the session shows, and anything that
went wrong.

## Not working yet

- Not run against a live organization: the instructions follow the kit's
  reference files, but no model has answered them yet.
- The worker cannot switch its own schedule off when the board is empty.
  Workaround: the precondition skips empty beats at no cost; switch the
  schedules off (`toggle_schedule`) when `squad_board_get` shows nothing open,
  claimed, in review or stuck.
- The sandbox does not survive between sessions. Workaround: the repository
  and the board are the record; the worker sets up from the setup task every
  session.
- A done task cannot be sent back by an agent. Workaround: the reviewer's
  random recheck adds a "Fix:" task; a person can reopen the old one on the
  board page.
- A task claimed five times without finishing is marked stuck and waits for a
  person.
