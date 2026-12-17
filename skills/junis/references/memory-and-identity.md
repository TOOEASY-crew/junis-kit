# Personality, memory and the wiki

Read this when the user wants to change how the squad speaks and thinks, what
it remembers about a person, or the shared notes it keeps.

## Contents

- Three layers
- Soul and identity
- Memory
- Wiki
- Typical requests

## Three layers

| Layer | Belongs to | What it holds | Reaches the model |
| --- | --- | --- | --- |
| Soul and identity | The organization | `soul.md`: values and way of reasoning. `identity.md`: tone and persona. | Built into the orchestrator's instruction |
| Memory | Each user | A profile and a layered diary of what was discussed | Appended to each orchestrator turn for that user |
| Wiki | The organization | Markdown documents, by key | Only when an agent calls a wiki tool |

Sub-agents receive none of these by themselves. A sub-agent's tone comes from
its own instruction.

## Soul and identity

| Job | Tool |
| --- | --- |
| See which files exist | `get_soul_directory` |
| Read one | `get_soul_content(file_key)` with `soul.md` or `identity.md` |
| Small change | `patch_soul_content(file_key, old_string, new_string)` |
| Full rewrite | `update_soul_content(file_key, content)` |
| See who changed it and when | `get_soul_history(file_key)` — every change (web, API, agent tools) is a numbered version |
| Undo a bad change | `restore_soul_version(file_key, version)` — the file becomes that version as a new version; ask the user first (every agent in the organization uses it from its next message) |

- Needs the owner or admin role.
- Braces are stored as parentheses. Read the file first and copy `old_string`
  from what you read.
- A change applies from the next request, also in open sessions. Earlier
  replies still show the old style, so test in a new conversation.
- Owners and admins can also change soul and identity by asking the
  orchestrator in chat (`update_soul`, `update_identity`).
- Version history (2026-11-10): `PUT /management/soul/<file>` accepts
  `expected_version` (the `version` you read) and `summary`; a stale version is
  refused with 409 `soul_version_conflict` instead of overwriting. Users restore
  from `https://junis.ai/team/soul` (History) or with `restore_soul_version`.
- `soul.md` is for principles: what the organization values, how to weigh
  trade-offs, what it never does. `identity.md` is for expression: tone,
  vocabulary, how to address people, language. Keep both short; they are part
  of every orchestrator call.
- These files set character, not procedure. Put steps and rules in agent
  instructions.

## Memory

| Tier | Content | Written by |
| --- | --- | --- |
| `user` (`user.md`) | The person's profile: role, preferences, standing instructions | The user, the orchestrator, or you |
| `d0` | Lasting truths: what the user asked to remember, and one dated line of insight per day | The orchestrator (`save_to_eternal_memory`) and the nightly consolidation of the daily log |
| `d1` | Daily log: the first 500 characters of each request and 800 of each answer, with the session id (the full transcript stays in the conversation and is searchable) | The platform, after every turn (not for anonymous website widget turns) |
| `d30`, `d90`, `d365` | Monthly, quarterly, yearly summaries | The platform, on the first night of each month, quarter and year |

Each orchestrator turn receives the profile, `d0`, the last two days of `d1`
and the latest monthly, quarterly and yearly summaries.

Memory is kept **per organization** (2026-11-10): a person who belongs to two
organizations has a separate profile, `d0` and diary in each, and a turn in
one organization never carries the other organization's conversations. The
memory API acts in the key's organization (or the `organization_id` you pass).

| Job | Tool |
| --- | --- |
| List a user's memory files | `get_memory_directory` |
| Read one | `get_memory_content(memory_type, file_key)` |
| Small change to the profile | `patch_memory_content(old_string=…, new_string=…)` |
| Rewrite the profile | `update_memory_content("user", "user.md", content)` |

- Only `user.md` can be written from here. The other tiers are read-only.
- Memory is the key owner's own. Leave `user_id` out: another person's id is
  refused with 403 `memory_target_not_self`, and a real person's memory
  changes only through their own conversation with the squad. The one
  exception is an account the organization provisioned, reached with the
  partner key and `junis_api`: `GET /management/memory/directory?user_id=<id>`,
  `GET /management/memory/<type>/<file_key>?user_id=<id>`, and for the profile
  `PUT /management/memory/user/user.md` or `POST …/patch` with `user_id` in the
  body ([partner-accounts.md](partner-accounts.md)).
- Pass arguments by name. The third positional argument of
  `patch_memory_content` is `replace_all`.
- File keys: `user.md`, `memory_d0.md`, `memory_YYYYMMDD.md`,
  `memory_YYYYMM.md`, `memory_YYYYQn.md`, `memory_YYYY.md`.
- Other members change their own profile or lasting facts by asking the
  orchestrator in chat ("remember that I prefer short answers").
- With an organization-level key even the key owner's own memory needs the
  owner or admin role.
- The user sees their memory at `https://junis.ai/memory` (Basic or Pro plan).
  Editing there may be switched off for the account; `patch_memory_content`
  always works for the profile.
- Pinning (`list_memory_pins`, `pin_memory`, `unpin_memory`; same `user_id`
  rule): a pinned `d0`, `d1`, `d30`, `d90` or `d365` file, or one line of
  `memory_d0.md`, is left as it is by the nightly jobs (they do not supersede,
  expire or compress it). The person can still edit it, and deleting the file
  removes its pins. Up to 50 pins and 4,000 characters of pinned lines per
  person. `user.md` is never rewritten overnight, so it is not pinned. A line
  is pinned by its exact current text; if the line changes, the pin shows
  `status: "missing"`.

### What agents saved right after reading outside content

An agent that read a web page, a document or another system's answer and
then saved to memory may have saved text that came from that content rather
than from the user. Only those writes are listed (a write with no outside
content before it in the run is not recorded here):
`list_memory_provenance(days)` (`GET /management/memory/provenance`), with
`written` and `replaced` text, the agent, the session, which kind of content
came before (`external_classes`: `web`, `documents`, `external`) and from
which tools, and `undo_available`.

1. After a run that read outside content, or when the user asks what was
   saved about them, list the items and show each `written` text.
2. For each one the user confirms, `resolve_memory_provenance(item_id, "keep")`:
   the memory stays and the item leaves the list.
3. For each one the user rejects, `resolve_memory_provenance(item_id, "undo")`,
   only when `undo_available` is true. Undo changes nothing and answers 409
   when it cannot be done safely: `not_undoable` (a full rewrite),
   `changed` (the text was edited since: fix it with `patch_memory_content`),
   `already_handled`.

Nothing is blocked while saving; the list is how the user checks. The same
`user_id` rule as the other memory tools applies. Without these tools (an
older hosted server): `POST /management/memory/provenance/<id>/keep` or
`/undo` through `junis_api`.

Every run is logged to the acting user's daily memory, including test runs and
runs sent through the API. Anonymous turns on the public website widget are
the exception: they never read or write the owner's memory. For squads called
by programs with data about other people, this matters: that data accumulates
in the key owner's memory and is fed into later prompts. Such integrations
should act on behalf of dedicated accounts
([partner-accounts.md](partner-accounts.md)). Tell the user when you see this
pattern.

## Wiki

Platform tools do not include the wiki. Use the API, the orchestrator or the
web page.

| Way | How |
| --- | --- |
| Through the API (key with `wiki:read` / `wiki:manage`, owner or admin) | `api GET /management/wiki`, `GET /management/wiki/content?file_key=…`, `GET /management/wiki/search?q=…`, `PUT /management/wiki/content` `{"file_key", "content", "annotation", "expected_version", "summary"}`, `POST /management/wiki/content/append` (existing pages only), `DELETE /management/wiki/content?file_key=…` |
| Mark a page as verified · check the wiki (2026-11-10) | `POST /management/wiki/verify` `{"file_key"}` confirms a page is correct today (the text and version stay; its review timer restarts). `GET /management/wiki/lint` lists pages past their review date, broken `[[links]]`, orphan pages (only when the wiki uses links), empty pages, pages without an annotation and pages near the size limit — no model call, nothing is changed. A page not edited or verified for the organization's review period (default 90 days, Team settings) is shown to agents as `review due`; they treat it as possibly outdated and ask the user to confirm. Pages can link to each other as `[[file_key]]`; `wiki_read` returns `links`/`backlinks`. |
| History of a page (where Junis has version history on; `status: "disabled"` otherwise) | `GET /management/wiki/versions?file_key=…` lists versions, `GET /management/wiki/versions/content?file_key=…&version=N` one version, `GET /management/wiki/versions/diff?file_key=…&from=…&to=…` the difference, `POST /management/wiki/versions/restore` `{"file_key", "version"}` puts one back (the kit asks first), `GET /management/wiki/deleted` lists removed pages. Agents read old versions with `wiki_history` and `wiki_read(version=N)`. |
| From an agent, safely | `junis_wiki` — `action: "get"` (content, version, sha256); `action: "put"` (refuses empty content, backs up the current page under the kit home, writes with the version it read — a change in between comes back as `conflict` — and reads back to compare; an existing page needs `confirmed=true` after the user agreed, a new page does not); `action: "append"` (existing pages; `archived_to` when the platform rolled the page over); `action: "verify"` (a person checked the page today — text and version stay, the review timer restarts); `action: "lint"` (no `file_key`; the platform's check plus a `findings` count — read-only) |
| From the command line, safely | `wiki get <file_key> [--out f]` (content, version, sha256), `wiki put <file_key> --file f\|--text=s [--annotation s] [--summary s] [--min-chars n]` — refuses an empty body, backs up the current page under the kit home (`backups/wiki/`), writes with the version it read (409 → `conflict` with the backup path), reads back and compares; replacing an existing page from an agent (no terminal) needs `--yes` after the user agrees, a new page does not — `wiki append <file_key> --file f\|--text=s`, `wiki list [--search text]` (page keys with annotations; `--search` keeps keys that contain the text, case-insensitive, names only), `wiki verify <file_key>` (marks the page verified; `not_found` for a missing page) and `wiki lint` (read-only; `findings` = number of items across all lists) |
| Through the orchestrator | Send a request: `run orchestrator "Add a wiki page 'pricing/2026' with the following content: …"` |
| By the user | `https://junis.ai/team/wiki` |
| By a sub-agent | Add the wiki tools it needs to its `tools` |

- Wiki tools work only when the acting user is an owner or admin of the
  organization; otherwise they answer `denied`. A scheduled run acts as the
  schedule's creator. One exception: where an owner or admin switched on
  "Members can read the organization wiki" in Team settings, the four reading
  tools (`wiki_list`, `wiki_read`, `wiki_search`, `wiki_history`) also work
  for members and for accounts the organization made. Writing stays with
  owners and admins.
- Personal pages: where the organization has personal wiki on, a key that
  belongs to a person (any role) reaches that person's own pages by writing
  the key as `@me/<key>` in the same calls (`GET /management/wiki/content?
  file_key=@me/notes`, `wiki get @me/notes`, `junis_wiki`). `GET
  /management/wiki` then lists them next to the shared pages, or alone for a
  plain member. Nobody else can open them, an owner included; an organization
  key gets 403 `personal_wiki_requires_user_key`, and 409
  `personal_wiki_disabled` means the organization has the feature off. The one
  exception is reading the pages of an account the organization made
  ([partner-accounts.md](partner-accounts.md)).
- Keys are paths such as `pricing/2026`, without leading or trailing slash and
  without `..`. Each page has a one-line annotation, which is what agents see
  in the index, so write it as a description of when to read the page.
- A page holds up to 100,000 characters. When `wiki_append` goes beyond that,
  the whole body moves to an archive page `<key>/archive/<time>` and the page
  keeps its header and the latest ~20,000 characters. `wiki_read` returns at
  most 20,000 characters per call (`offset`, or `tail=true` for the end).
- `wiki_append` adds to an existing page only; on a missing page it fails and
  says to use `wiki_create`. For a running log, give the agent `wiki_create`
  as well and say in its instruction to create the page when the append
  reports it missing, or create the page once before the first run
  (`PUT /management/wiki/content` with a heading and an annotation; the kit
  asks the user first because PUT can overwrite). To change a page nobody
  else may have edited meanwhile, read it first and send its `version` as
  `expected_version`: a stale one is refused with 409 `wiki_version_conflict`
  instead of overwriting.
- Agents cannot delete pages. Delete through the API above or in the web app.
- Search (`wiki_search`, `GET /management/wiki/search`) puts pages whose key
  matches first, then annotation matches, then pages with the words in a
  heading.
- A page that says how a recurring job is done (a playbook): key
  `playbooks/<topic>`, one topic per page, an annotation that starts with the
  one agent or person who writes it, and rules quoted word for word with a
  `[[key]]` link to their source. Agents read it only when they call
  `wiki_search` or `wiki_read`, so name the page in the instruction that
  needs it.
- Every write is recorded in the organization's audit log.

Use the wiki for things agents should look up when needed: procedures, price
lists, decision records, running logs of a recurring job. Use soul for what
should colour every answer, and memory for what concerns one person.

## Typical requests

| The user says | Do |
| --- | --- |
| "Make it sound more formal" | Patch `identity.md`. Test with a new conversation. |
| "It should always put customer safety first" | Patch `soul.md`. |
| "Remember that I am the marketing lead" | Patch the user's `user.md`. |
| "Learn how I write from my sent mail" | No platform feature is needed. Link the person's mail app to the orchestrator ([connections.md](connections.md)) with only the tools that read mail, none that send or delete. Add to its instruction: on request, read about twenty recent sent messages, describe the writing style in at most eight lines (greeting, length, formality, sign-off, language) without quoting a message, a name or an address, and save that with `update_user_memory`. Run it on request, not on a schedule; each person connects their own mailbox. The save is listed by `list_memory_provenance` as made after reading outside content. |
| "Keep a log of what the weekly job found" | Give the job's last agent `wiki_append` and `wiki_create`, name the page in its instruction, and say to create it when the append reports it missing. |
| "What does it know about me?" | Read the memory directory and summarize; point to `https://junis.ai/memory`. |
| "Did it save something from that page?", "take that back" | `list_memory_provenance`, show the items, then keep or undo each one the user names ("What agents saved right after reading outside content"). |


## Squad notes, replaced memory and the outside-content mark (2026-12-14)

- **Squad notes** (organization setting, off by default; `GET/PUT /management/memory-scopes`): an agent saves a note with `save_to_eternal_memory(scope="squad")` and it reaches every user's conversation with that squad. Only owners and admins (or members, by the setting) write them; app users never; no personal information. Turning it off keeps the notes and stops showing them. 409 `not_ready` = the server has not switched its memory table yet — try later.
- **Replaced memory**: the nightly consolidation keeps the files it replaced for a while (`GET /management/memory/superseded` — no text); bring one back with `POST …/superseded/<id>/revive`.
- **Outside-content mark** (an organization policy, off by default): memory written right after the agent read outside content is shown in the conversation with a "saved right after outside content" mark until someone keeps or undoes it (`list_memory_provenance` shows `marked`). It never blocks the write.
- **Wiki pages**: a page an owner or admin locked cannot be changed by agents or API keys (409 `page_locked` — do not retry; edit it in the web wiki editor or unlock it). Inside a parallel step write with `wiki_update(expected_version=…)`, `wiki_append` or `wiki_edit` so siblings do not overwrite each other. With precise reads on (`wiki_precise_read`), `wiki_read` takes `section`, `lines` or `head_chars` and `wiki_search` takes `file_key`. Undo what one run wrote: `junis_wiki` action `runs` → `undo_run` without confirmation (the plan, with `skipped` reasons) → `undo_run` confirmed (call again while `remaining > 0`). A secret left in an old version: fix the current page, then `redact` that version (erased for good). Whole-wiki export and import: `GET /management/wiki/export?prefix=` (ZIP) and `POST /management/wiki/import` (multipart `file`, `prefix`, `dry_run`).
