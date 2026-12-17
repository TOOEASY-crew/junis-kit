# Command line contract

What `junis.mjs` promises to scripts and agents that call it. The skill's
`references/troubleshooting.md` carries a short version of the same table.

## Output

- The result is one JSON document on stdout. Messages for people go to stderr.
- A failure is also one JSON document on stdout:

| Field | Always | Meaning |
| --- | --- | --- |
| `error` | yes | The error code (table below). `internal` is a defect in the kit, not an answer from the platform. |
| `message` | yes | What happened, in words. |
| `action` | yes | The kind of next step: `sign_in`, `fix_input`, `ask_owner`, `retry_later` or `none` (below). |
| `status` | when the platform answered | The HTTP status of the platform's answer. |
| `hint` | usually | The next step in words, for the person or the agent. |
| `detail` | sometimes | The platform's error body, or the connection steps after `not_logged_in`. |

`action` values:

| `action` | Meaning |
| --- | --- |
| `sign_in` | Connect again, or with another key (`login`, `login --browser`). |
| `fix_input` | Change the command or its input and run it again. This includes running it again with the confirmation the user agreed to (`--yes`, `confirm_cost`, a preview's `confirm_token`). |
| `ask_owner` | An organization owner or admin, or the account's plan or balance, has to change something first. |
| `retry_later` | The same command can succeed later. For agent runs, read the session status instead of sending the message again. |
| `none` | Nothing the caller can change. Report it. |

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success. |
| 1 | Any failure not listed below. |
| 2 | Misuse: a usage error, an unknown command, or a destructive call without `--yes` from a non-terminal (`needs_confirmation`). |
| 3 | Credentials: not logged in, or the key was rejected (`not_logged_in`, `unauthorized`, or HTTP 401). |
| 4 | Permission: HTTP 403, whatever the error code (`forbidden`). |
| 5 | Not found: `not_found`, `agent_not_resolved`, or HTTP 404. |
| 6 | Conflict: `conflict`, or HTTP 409. |

`api_error` and `mcp_http_error` take their exit code and `action` from the
HTTP status. Codes 3 to 6 are new in 0.2.0; a script that tests `== 1` for
every failure sets `JUNIS_KIT_LEGACY_EXIT=1` to keep the 0.1.0 codes (0, 1
and 2). `lint`, `doctor` and `run` report their own outcome with 0 or 1 in a
successful JSON result, as before.

## Error codes

The test `tests/cli.test.mjs` collects every code written in the scripts and
fails when this table misses one or lists one that no longer exists.

| Code | Exit | `action` | When | Next step |
| --- | --- | --- | --- | --- |
| `unauthorized` | 3 | `sign_in` | The platform rejected the key (401; a 403 from the hosted server is exit 4). | Copy a current key and connect again. |
| `not_logged_in` | 3 | `sign_in` | No key is stored or set. | Follow `detail` (the connection steps). |
| `bad_key` | 1 | `sign_in` | The pasted text is not a Junis key. | Copy the key again from the API keys page. |
| `no_key_in_clipboard` | 1 | `sign_in` | The clipboard holds no key. | Copy the key, then connect again. |
| `no_clipboard` | 1 | `sign_in` | No clipboard tool on this machine. | Use `login --browser` or `login --key-stdin`. |
| `key_not_checked` | 1 | `retry_later` | The approved key arrived but could not be checked. | Run the same login again. |
| `login_expired` | 1 | `sign_in` | The browser key request expired. | Start `login --browser` again. |
| `login_invalid` | 1 | `sign_in` | The platform refused the key request. | Start `login --browser` again. |
| `login_host_changed` | 1 | `sign_in` | The key request was started for another server. | Start `login --browser --restart`. |
| `no_pending_login` | 1 | `sign_in` | No browser key request is waiting. | Start `login --browser`. |
| `access_denied` | 1 | `sign_in` | The user declined the key request. | Start again only if the user wants to connect. |
| `browser_login_unavailable` | 1 | `retry_later` | The browser key request could not be started (too many requests, or a platform without it). | Wait a minute and retry, or paste a key (`login --from-clipboard`). |
| `refresh_rejected` | 3 | `sign_in` | The platform refused to renew a short-lived key (its refresh token was spent, expired or revoked). | Log in again: `login --browser --short-lived`. |
| `refresh_unavailable` | 3 | `sign_in` | The short-lived key ended and the platform no longer renews short-lived keys. | Log in again (`login --browser`). |
| `refresh_failed` | 1 | `retry_later` | The short-lived key ended and renewing it failed for now (network, 5xx). | Retry in a minute; if it keeps failing, log in again. |
| `refresh_busy` | 1 | `retry_later` | Another process on this machine was renewing the key and did not finish. | Retry in a minute. |
| `unknown_profile` | 1 | `sign_in` | No key is stored under the named profile. | Store one with `login --profile <name>`. |
| `organization_key` | 1 | `sign_in` | An organization key cannot switch organizations. | Use a personal key, or the key's own organization. |
| `forbidden` | 4 | `ask_owner` | The key cannot reach the organization or resource (403). | Check the organization id, the role there and the resource's organization. |
| `insufficient_scopes` | 1 | `ask_owner` | The key lacks a permission. | Add the permission to the key (the hint names it). |
| `subscription_required` | 1 | `ask_owner` | The account has no Basic or Pro plan. | Subscribe. |
| `payment_required` | 1 | `ask_owner` | The paying balance is out of credits. | Buy credits; the owner pays for organization credits. |
| `not_found` | 5 | `fix_input` | The id or name does not exist in this organization. | List the resources and use an id from the answer. |
| `agent_not_resolved` | 5 | `fix_input` | No agent matches the name given to `run`. | Use a name or id from the list in the error. |
| `conflict` | 6 | `fix_input` | The resource exists, is in use, or changed since it was read. | Read the current state and retry with exact values. |
| `usage` | 2 | `fix_input` | The command or its arguments are wrong. | Read `--help`. |
| `needs_confirmation` | 2 | `fix_input` | A destructive call ran without a terminal and without `--yes`. | Ask the user; only if they agree, run it again with `--yes`. |
| `invalid_request` | 1 | `fix_input` | The platform refused a field (422). | Check the tool schema with `tools describe`. |
| `no_organization` | 1 | `fix_input` | No organization was named and the account has no default. | Pass an organization id. |
| `organization_not_resolved` | 1 | `fix_input` | No organization matches the name given. | Use an id from `org list`. |
| `bad_organization_id` | 1 | `fix_input` | The organization id is not a UUID. | Use an id from `org list`. |
| `bad_path` | 1 | `fix_input` | The path is a full URL or leaves the External API. | Pass a path such as `/brain/sources`. |
| `bad_json` | 1 | `fix_input` | `--json` or the payload file is not valid JSON. | Fix the JSON. |
| `bad_scopes` | 1 | `fix_input` | `--scopes` names an unknown set or permission. | Use `read-only`, `operator`, `all` or permission names. |
| `bad_snapshot` | 1 | `fix_input` | The file is not a squad snapshot. | Name a file written by `snapshot`. |
| `bad_tool` | 1 | `fix_input` | A kit tool was named where a platform tool belongs. | Call the kit tool directly. |
| `bad_url` | 1 | `fix_input` | A configured URL is not a valid URL. | Fix the environment variable. |
| `bad_env_reference` | 1 | `fix_input` | An `@env:` reference is malformed. | Write `@env:NAME`. |
| `env_not_set` | 1 | `fix_input` | An `@env:` reference names an unset variable. | Set the variable. |
| `insecure_url` | 1 | `fix_input` | A configured URL is not HTTPS (and not this machine). | Use HTTPS. |
| `host_not_allowed` | 1 | `fix_input` | A configured URL is outside junis.ai and this machine. | Set `JUNIS_ALLOW_CUSTOM_HOST=1` only for a host the user runs. |
| `redirect_refused` | 1 | `fix_input` | The server answered with a redirect. | Use the exact endpoint URL. |
| `file_not_found` | 1 | `fix_input` | A file named in the command does not exist. | Check the path. |
| `file_too_large` | 1 | `fix_input` | An attached or read file is over the limit. | Send a smaller file. |
| `empty_body` | 1 | `fix_input` | A wiki write has no text. | Pass `--file` or `--text`. |
| `empty_payload` | 1 | `fix_input` | The payload file is empty; nothing was sent. | Check the step that should have written the file. |
| `empty_instruction` | 1 | `fix_input` | The body sets `instruction` to an empty string, which would erase it. | Send the full text, or leave the key out. |
| `empty_content` | 1 | `fix_input` | The body sets `content` to an empty string, which would erase the page. | Send the full text, or leave the key out. |
| `body_too_short` | 1 | `fix_input` | A wiki page would shrink below `--min-chars`. | Check the text; lower `--min-chars` only on purpose. |
| `unknown_tool` | 1 | `fix_input` | No tool has this name. | Use a name from the suggestions or `tools`. |
| `not_read_only` | 1 | `fix_input` | `junis_read_tool` was asked to run a tool that changes data. | Use `junis_call_tool`. |
| `no_agents` | 1 | `fix_input` | `install` found no supported agent. | Name the agents with `--agents`. |
| `confirm_cost` | 1 | `fix_input` | A Knowledge request needs the user's agreement to a cost estimate. | Show the estimate; only after agreement, send it again with `confirm_cost` true. |
| `preview_first` | 1 | `fix_input` | Replacing the knowledge map needs a preview first. | Preview, show the difference, then send the `confirm_token`. |
| `rate_limited` | 1 | `retry_later` | A rate limit was reached (429). | Wait the Retry-After time. |
| `timeout` | 1 | `retry_later` | No answer in time; the server may still be working. | For runs, read the session status. |
| `network` | 1 | `retry_later` | The server could not be reached. | Check the network and the configured URLs. |
| `mcp_no_reply` | 1 | `retry_later` | The hosted server sent no reply. | Retry once. |
| `cancelled` | 1 | `none` | The command was cancelled. | Nothing. |
| `internal` | 1 | `none` | A defect in the kit. | Report the command and the message. |
| `tool_error` | 1 | `none` | A platform tool failed without a known class. | Read the message. |
| `mcp_error` | 1 | `none` | The hosted server returned a protocol error. | Read the message. |
| `mcp_incomplete` | 1 | `none` | The hosted server asked for input the kit cannot give. | Use the web app for this step. |
| `unsupported` | 1 | `none` | This platform version lacks the feature. | Nothing until the platform has it. |
| `verify_failed` | 1 | `none` | A wiki page read back differs from what was sent. | Compare with the saved backup the message names. |
| `backup_failed` | 1 | `none` | No backup file could be written under the kit home. | Check the kit home's disk and permissions. |
| `personal_knowledge_not_confirmed` | 1 | `none` | The platform did not confirm personal Knowledge. | Follow the hint; a write may have reached the organization's Knowledge. |
| `api_error` | by status | by status | The External API answered with an error of no known class. | 401 → `sign_in`, 403 → `ask_owner`, 404/409/other 4xx → `fix_input`, 429/5xx → `retry_later`. |
| `mcp_http_error` | by status | by status | The hosted MCP server answered with an HTTP error. | As for `api_error`. |
