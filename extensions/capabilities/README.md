# Tools & Shortcuts

This extension adds a compact **Tools & Shortcuts** widget below Todos in the fullscreen sidebar. It shows active and registered tool counts, a preview of prompt templates, and the number of available skill commands.

Use `/capabilities` to browse the current session's tools, prompt templates, skills, and extension commands. You can also start with a search, e.g. `/capabilities deferred` or `/capabilities review`. Type to filter, use the selection keys to move through results, and inspect the selected item's description and source. Tool entries are read-only; active status and exposure (such as `direct`, `deferred`, or `codemode`) are shown separately.

Selecting a slash command inserts it into the editor without running it. The picker asks before replacing an existing draft. The command also works with the sidebar hidden or in the regular TUI.
