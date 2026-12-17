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
- The platform has no inbound webhook address of its own for arbitrary
  systems. Workaround: `relay.mjs`, which you host, calls the External API with
  `background: true` and an `Idempotency-Key`. Systems that can run the kit's
  command line (CI jobs) can use the kit instead (the skill's `running.md`,
  "Starting a run from an event").
- An `Idempotency-Key` is kept for 24 hours; a redelivery after that starts a
  new run.
- `relay.mjs` was checked for syntax only (`node --check`), not run against the
  platform.
- The draft is not sent anywhere. A person sends it, or you add a sending step
  with its own confirmation.
