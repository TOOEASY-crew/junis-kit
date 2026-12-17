# Releasing junis-kit

Read this when cutting a version (`v<x.y.z>`). Every step runs on the
maintainer's machine; CI runs `npm run check` only and never calls a model or
the platform. Do the steps in order: a later step relies on an earlier one.

## Contents

- [Steps](#steps)
- [Other agents](#other-agents)
- [If something goes wrong](#if-something-goes-wrong)

## Steps

1. **Behaviour evals, once.** `claude plugin eval . --no-publish --trust-plugin`
   runs every case under `evals/` in an isolated Claude Code session, with and
   without the plugin. It is billed to the Claude account that runs it
   (the 0.1.0 run of 20 cases cost about $37; see `evals/history/0.1.0.md`).
   To re-run only failing cases, pass their folders; the summary below keeps
   the newest result per case.
2. **Summarize.** `node scripts/summarize-evals.mjs evals/results/<timestamp> [more]`
   writes `evals/history/<version>.md`: date, kit version and scripts build,
   Claude Code version, pass and score per case, failed grader names, cost. It
   never copies prompts, transcripts or judge explanations. Read the "Not
   passed" list: a case that failed for a reason in the skill blocks the
   release; a case that failed for the eval tool (all runs ended in an error)
   is re-run once, and if it fails again it is listed in the CHANGELOG as known.
3. **Catalogue.** When the hosted server changed its tools since the last
   release, `npm run fixture -- <tools/list snapshot>`, fix the numbers the
   documents state (`npm run check` names them) and measure the hosted guide
   again (`guideK` in `tests/skill.test.mjs`).
4. **Version.** `node scripts/build-manifests.mjs --set-version <x.y.z>`. It
   writes `kit.json`, `package.json`, the scripts' `KIT_VERSION` and the
   skill's `version`, and regenerates every manifest.
5. **Documents.**
   - `CHANGELOG.md`: move "Unreleased" under `## [<x.y.z>] - <date>`; a
     change that can break a user's script (command, flag, output, exit code)
     goes under "Breaking" with the switch that brings the old behaviour back
     for one version. Leave an empty "Unreleased".
   - Both READMEs and `SECURITY.md`: the pinned tag `JUNIS_KIT_REF=v<x.y.z>`
     and the supported versions.
   - `examples/*/VERIFIED.md`: add any live run done for this version.
6. **Check.** `npm run check`, then `claude plugin validate .`.
7. **Commit and tag in the same push.** Commit, tag `v<x.y.z>` on that commit,
   and push both together (`git push origin main v<x.y.z>`): the READMEs point
   at the tag, so a push without it leaves the install line broken.
8. **After the push.** Check that the pinned install line of the READMEs works:
   `https://raw.githubusercontent.com/TOOEASY-crew/junis-kit/v<x.y.z>/install.sh`
   returns 200, and the line with `sh -s -- --dry-run` (README, "Install")
   lists the agents it would register without changing anything.

## Other agents

Behaviour evals run in Claude Code only. For Codex, Cursor and the Gemini CLI,
install the release with `junis install --agents <agent>` in a scratch home
(`--home <dir>`) and run three cases by hand against the eval mocks:
`connects-before-building`, `follows-a-long-run` and
`keeps-secrets-out-of-instructions`. Record pass or fail per agent in the
version's history file under a "Manual checks" heading. Do not claim more in
the READMEs' "Tested with" table than these checks show.

## If something goes wrong

- A tag pushed on the wrong commit: push a new patch version; never move a
  published tag (pinned installs already fetched it).
- A release that breaks users: tell them the switch from the CHANGELOG's
  "Breaking" section, or the previous tag (`JUNIS_KIT_REF=v<previous>`), and
  release a fix.
