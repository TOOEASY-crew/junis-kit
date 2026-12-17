# Connecting to Junis

Read this when the connection state says `logged_in: false`, when a call is
rejected for access reasons, or when the user wants another account,
organization or environment.

## Contents

- First connection
- Which key the user needs
- Choosing the organization
- Access errors
- Other environments and accounts
- Disconnecting

## First connection

The user approves once in the browser. You do the rest. Nothing is copied, so
this works in remote shells and containers too.

1. Tell the user, in their language: you will give them a Junis page where they
   approve a key for this agent. Signing in with Google creates an account on
   first use. Using Junis from outside the web app needs a Basic or Pro plan
   (`https://junis.ai/subscription`).
2. Start the request: tool `junis_connect` with `method: "browser"`, or command
   `login --browser`. The result has a link (`verification_uri`); give it to
   the user. In a terminal the command also opens it.
3. The user opens the link, signs in, checks the 33 permissions asked for
   (every permission this skill's tools and references use; the web "Coding
   agents" preset also holds two admin scopes, which are not asked for),
   presses Approve and comes back. A platform that does
   not offer one of them yet is asked again for the ones it has, so the page
   then shows fewer.
4. Finish: call `junis_connect` with `method: "browser"` again. After it
   returns the link, the tool keeps waiting in the background and stores the
   key the moment the user approves; the next call reports the result, waiting
   up to 45 seconds if the approval is still pending, and shows the link again
   if it is not approved yet. The command `login --browser` run by an agent
   (no terminal) returns the link at once; run it again after the user
   approves, within five minutes of the approval: it continues the same
   request and waits up to 90 seconds. A person at a terminal waits in the
   command itself. Either way the key is verified and saved in
   `~/.junis-kit/credentials.json`, readable only by the user.
   A request waits about five minutes for approval, and an approved key waits
   five minutes to be collected. A 429, a 5xx or a refusal from a proxy while
   waiting is retried. Each profile has its own waiting request, reused only
   for the same server; `restart: true` (`--restart`) discards it and starts
   anew.
5. Read the result.
   - `connected: true` with one organization: it becomes the default. Tell the
     user you are connected and to which organization.
   - Several organizations: ask which one to work in (see below).
   - No organization: offer to create one.
   - An error: see "Access errors", or [troubleshooting.md](troubleshooting.md)
     for errors of the login itself.

The new key is listed on `https://junis.ai/settings/api-keys` as "Junis kit-…".
It lasts one year and counts toward the limit of five active keys.

A short-lived key: `login --browser --short-lived` asks for a key that lasts
24 hours and renews itself with a one-time refresh token stored next to it in
the credential file (shortly before it ends, or when the platform rejects it).
Two processes on the machine never renew it twice: one waits for the other.
A platform that does not offer short-lived keys issues the usual key, and the
result says so. If renewing fails for good (`refresh_rejected`,
`refresh_unavailable`), the user logs in again. A key from `JUNIS_API_KEY` or
pasted never renews. Without the flag nothing changes.

A narrower key: `login --browser --scopes read-only` asks only for reading
(sessions, agents, organizations, content, RAG, Knowledge and wiki reads),
`--scopes operator` adds running squads and reading their results, and a
comma-separated list of permission names asks for exactly those. Without
`--scopes` the request asks for every permission the skill uses (the default;
building needs it), less any the platform does not offer yet. A named request
the platform refuses is an error, never widened or narrowed. The clipboard
route has no such option: the user picks the permissions when creating the key
on the API keys page, and `JUNIS_API_KEY` works with a key of any width.

Other ways to connect:

- Clipboard: the user opens `https://junis.ai/settings/api-keys`, presses "New
  Key", presses "Coding agents (recommended)", names the key (for example
  "coding agent"), creates it, presses the copy button next to it and says it
  is copied. Then call `junis_connect` (the default method) or `login
  --from-clipboard`: the key is read, verified and stored, and the clipboard
  is cleared. Do not use the automatic `junis-magic-auto` key: it is a key
  the platform uses; leave it in place. At the five-key limit, revoke a key no
  longer in use (never `junis-magic-auto`).
- Hidden prompt: the user runs `node <skill folder>/scripts/junis.mjs login`
  in a separate terminal window. Started by an agent (no terminal), `login`
  returns the setup steps instead of a prompt.
- Automation: set the environment variable `JUNIS_API_KEY`.

Ask the user never to paste a key into the chat: a pasted key stays in the
conversation history. If they paste one anyway, use it (`login --key-stdin`
with the key on standard input, never as a command argument), then suggest they
revoke it on the API keys page and create a new one.

## Which key the user needs

| Key | Starts with | Can do |
| --- | --- | --- |
| User-level | `jns_user_` | Everything in this skill, across all the user's organizations; building needs the role owner or admin in that organization. |
| Organization-level | `jns_live_` | One organization. Made by an owner or admin at `https://junis.ai/admin/dashboard` → API Keys. By default it only runs agents and reads sessions; management permissions can be picked when it is created. Partner permissions (accounts for another app's users) exist only on these keys. It works in its own organization only. |

A key from browser login or the "Coding agents (recommended)" preset holds
every permission below that the platform offered when it was made. A key made
with the default permissions covers building, running, schedules, skills, MCP,
Composio and RAG, and needs these added for seven more areas:

| Area | Permission to add |
| --- | --- |
| Knowledge (Second Brain) through the API | `brain:read`, and `brain:manage` for any change: sources, the knowledge map, graph imports and their previews |
| The user's own credential vault | `secrets:manage` |
| Deleting RAG documents (`delete_datastore_file`, `DELETE /rag/...`) | `rag:delete` |
| The organization wiki through the API | `wiki:read`, `wiki:manage` |
| The squad board through the API ([agent-tools.md](agent-tools.md), "Squad board") | `board:read`, `board:manage`. Never part of any default; a key made before the board existed lacks them too. Both need an owner's or admin's key. The agents' own `board_*` tools need no key permission. |
| Actions ([actions.md](actions.md)) | `actions:read`, `actions:manage` for connections, drafts and assignment, `actions:run` to run. Never part of any default; a key made before Actions existed lacks them too. Reading and managing need an owner's or admin's key; a member's key runs only the actions whose definition lists `MEMBER` in a roles rule |
| Junis Space through the API ([publishing.md](publishing.md): checking a page, publishing or updating a link, versions, leaderboards, the team gallery) | `spaces:read`, `spaces:manage`. Never part of any default; a key made before 2026-11-25 by browser login lacks them too. Both need an owner's or admin's key. Publishing from the chat and everything a published page does for its viewers need no key permission. |

To add a permission, the user presses "Add permissions" next to the key on the
API keys page, or connects again with browser login. Permissions can be added
to a key but not removed: to drop one, revoke the key and make a new one. An
account can hold five active keys. Creating a key needs a Basic or Pro plan
(credit packs alone do not count); the automatic key exists without one but
does not work until the account subscribes.

Leave `junis-magic-auto` in place; it is a key the platform uses. Create a new
key for this kit instead of revoking it.

## Choosing the organization

`junis_status` lists the organizations the key can reach, with the user's role
in each. Building and managing need the role OWNER or ADMIN.

- Set the default with `junis_use_organization` (name, slug or id). It is stored
  on this machine only.
- The default is a convenience for reads. On every call that changes something,
  still pass `organization_id` explicitly, taken from the status result.
- When the user names an organization mid-conversation ("now do the same for
  GlobexSales"), resolve the name to its id and say which organization you are
  switching to.
- To create one: `create_organization` with `name` (at least three characters)
  and a lowercase, hyphenated `slug`. A taken slug gets a random suffix: use the
  returned `id` and `slug`; the orchestrator is `orchestrator-<returned slug>`.
  Creating an organization also switches the user's web app to it; say so.
  Plans limit how many organizations an account can own (Free 1, Basic 3, Pro
  unlimited); a limit error names the plan.
- To rename an organization or change its description: `update_organization`
  (owner or admin of that organization). Renaming also renames its orchestrator to
  `Orchestrator_<new name>`; its id `orchestrator-<slug>` stays. Never send
  `settings` through `junis_api PUT /management/organizations/<id>`: it
  replaces all of the organization's settings. When the answer to an
  organization update carries `not_applied`, tell the user each entry: its
  `code` says why it was not changed (`web_only`: the user changes it in the
  Junis web app; `use_endpoint`: call the endpoint named in `endpoint`; the
  other codes mean the value cannot be set by a request).

## Access errors

| You see | Meaning | What to do |
| --- | --- | --- |
| `not_logged_in` | No key stored | Run the first connection steps. |
| 401, "Invalid or expired API key" | Key revoked, expired (a key lasts the days picked when it was made, one year by default; the API keys page shows the days left) or mistyped | Connect again (browser login makes a new key). |
| 403 `ip_not_allowed` | The key is limited to allowed IP addresses and this request came from another one | Use the key from an allowed address. A hosted connection (the hosted Junis MCP server) needs a key without an IP list, or OAuth. An owner or admin sets or clears the list on the API keys page or with `PATCH /management/api-keys/<id> {"allowed_cidrs": [...] \| null}`. |
| 429 `too_many_invalid_keys` | Too many wrong keys from this address | Show it, wait the `Retry-After` time, then fix the key. |
| 403 `subscription_required`, `no_subscription`, `invalid_plan` | No active Basic or Pro plan | The user subscribes at `https://junis.ai/subscription`. Then retry. |
| 402 `insufficient_credits` | The paying balance is empty. Credits belong to people: by default the organization owner pays for everyone | Credits are bought at `https://junis.ai/subscription`. "Organization credits are insufficient" or `billing_role: member` means the owner must add them. Schedules switched off for this reason must be enabled again. |
| 403 `insufficient_scopes` | The key lacks a permission; the message lists `missing_scopes` | Personal key: the user adds them ("Add permissions", above) or connects again with browser login (it asks for every permission the skill uses that the platform offers). Organization key: an owner or admin makes a new one with those permissions picked (it cannot be extended). |
| 403 "Organization admin or owner access required" | The user is a MEMBER there | An owner or admin changes the role at `https://junis.ai/team/members`, or pick another organization. |
| 403 "You don't have access to this organization" | The UUID is not an organization this key's user belongs to | Resolve the id with `list_organizations`. (A name or slug is refused earlier as `bad_organization_id`.) |
| 403 `email_domain_not_allowed` | The organization restricts member email domains | An owner or admin allows the domain at `https://junis.ai/admin/dashboard` → Settings. |
| 400 "No organization specified" | No `organization_id` and no default | Pass `organization_id`. |
| 429 `rate_limit_exceeded` | Over the key's limit (by default 100 calls a minute; 2,000 an hour for a personal key, 3,000 for an organization key) or the organization's (300 a minute by default). The key's own limits are shown on the API keys page and can be raised there (up to 1,000 a minute, 100,000 an hour); the response's `X-RateLimit-*` headers show them too | Wait the `Retry-After` time. Never retry in a loop. |

An empty list is not always an empty organization: members see only their own
sessions and schedules.

## Other environments and accounts

| Need | How |
| --- | --- |
| A second account or a test key | `login --profile <name>` stores a separate key; the key in use stays the same unless none was stored yet. A plain `login` always stores the user's own key as `default` and makes it the key in use (a partner key stored first is kept). Use the other key with `--profile <name>` after a command, or `profile="<name>"` on `junis_api`. `status` lists stored profiles under `other_profiles`. |
| Private deployment | Set `JUNIS_API_BASE`, `JUNIS_MCP_URL` and `JUNIS_WEB_URL`. Use the exact MCP URL without a trailing slash. A host outside `junis.ai` (and not this machine) is refused with `host_not_allowed` until `JUNIS_ALLOW_CUSTOM_HOST=1` is set as well; `junis_status` then names the host. A `login` under an override saves the address in the profile. |
| Accounts for another app's users (partner integration) | An organization key made with "Connect users from my own app", stored with `login --profile partner`. Everything else is in [partner-accounts.md](partner-accounts.md). A user key gets 403 on all of it. |

## Disconnecting

`logout` removes the stored key in use from this machine (`logout --profile
<name>` removes another one), and any waiting browser-login request. A
short-lived key's login is revoked on the platform first (`refresh_revoked`
in the result). Other
stored keys stay but are not used until
named or logged in again. A key itself stays valid until the user revokes it on
the API keys page. `uninstall --purge` removes the kit, every stored key and
any waiting browser-login request.


## Organization security and policies (2026-12-14)

- **Two-step sign-in for admins and re-confirmation**: an owner turns them on (`PUT /management/security-policy {require_mfa_for_admins: true, step_up_auth: true}` — turning on only; the owner must have an authenticator app first, else 409 `enroll_first`). Admins without it get 14 days, then 403 `mfa_required` until they set it up in Settings › Security and sign in again.
- **Company sign-in (SSO)** and **SCIM provisioning** are set up by an owner in the web Team settings only (Single sign-on: verify the domain with a DNS TXT record, connect the IdP with the secret as an Org Key name, sign in once with SSO, then Require SSO; SCIM: create the token there and give the IdP the SCIM address). A key cannot change sign-in.
- **Admin policies** (`GET/PUT /management/policies`, scope `policies:read` / `policies:write`): settings an ordinary organization update does not change — it answers `not_applied` and points here. Conversation retention: preview (`POST /management/retention/preview {conversation_days}` → counts and a `confirm_token`) → enforce with the token inside the policy value; deletion starts after 7 days of observation and usage and billing records stay. A legal hold stops retention and organization deletion. Memory summary retention (2026-12-15, a separate policy `memory_summary_retention` `{days: 180|365|730|1095|1825, mode}`, owner only): preview with `POST /management/retention/preview {memory_summary_days}` (its own `confirm_token` — not interchangeable with the conversation one); it deletes each person's long-term memory summaries (the d0 file and monthly, quarterly and yearly summaries) not written for that long, keeps pinned memories, and the assistant then remembers less about those people. Same 7 days of observation, and nothing happens until the server runs the retention sweep.
- **All protections in one read** (2026-12-16): `GET /management/policies?include=related` (hosted tool `get_org_policies(include_related=true)`) adds `related` — the other protections (tool policy, always allow, sandbox egress, API key lifetime, session lifetime …) with their current state and where each is changed (`change_at.web` / `change_at.external`). `active` = in effect on this server; `server_off` = the server switched it off whatever the setting; `org_flag_off` (tool rules and unattended approvals only) = confirmation cards are off for this organization, so calls that would ask are blocked; a row the key may not read is only `{key, title, restricted: true, required_scopes}` — name the scope, do not guess the value. Read only: change each with its own route or tool. A platform without it returns no `related` — say so, do not guess.
- **Per-person spend limits** (`GET/PUT /management/spend-limits`): limits per role, a team limit, alerts and per-person overrides; a run at its limit stops before the next model call (it may go slightly over). A stopped schedule shows `[EXECUTION_PAUSED]`.
- **API key checks**: `management_confirm_tokens: enforce` makes deletions and rollbacks through the API take a preview token (`POST /management/confirm-tokens` → show `summary` → send the change with `confirm_token`); give the `tools:confirm` scope only to a key that sends decisions a person made on their own screen, never to a key that runs agents.
- `doctor` and `GET /key` show what the connected key may do and when it expires.
