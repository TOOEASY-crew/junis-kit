# Braces in instruction text

How the runtime reads `{...}` in an agent instruction before every model call.

- `{name}` where `name` is an identifier (letters, digits, `_`, Korean single words included) is read as a session-state key. When the key is absent it becomes an empty string, and the surrounding text silently loses that part.
- `{name?}` is the optional form: empty string when absent, without an error. Use it for another agent's `output_key` that may not have run yet, and tell the agent what to do when the value is empty.
- `{artifact.name}` (with or without `?`) is not supported: every run of the agent fails, and saving a new one is rejected.
- `${name}` and `\{name}` stay as written. `{{name}}` is not an escape: it is still read as `{name}`.
- Spaces just inside the braces are ignored: `{ name }` is read as `{name}`.
- Runs that are not identifiers (`{ "a": 1 }`, `{1,2}`, `{two words}`) stay as written.
- To show a literal placeholder to the model, write `<name>` or describe it in words.

Check a draft with the instruction lint (`POST /external/management/instructions/lint`, or `junis_lint_instruction`) before saving.
