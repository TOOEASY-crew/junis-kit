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
- The reviewer counts words and checks numbers with the model, not with code.
  Where an exact check matters (length limits for a channel), add a reviewer
  with `execute_code` or the sandbox and keep the rubric.
- After three rounds without a pass, the last draft is returned with its
  failed requirements; nothing asks the person to decide mid-run.
