# Changelog

## 0.1.4 (2026-12-19)

Routing and limits are the same as in 0.1.3.

### Added

- The MIT license, an icon, and links to the repository in the plugin's metadata.
- Install and uninstall steps in the plugin's README, and a note on which models it uses.

### Changed

- Messages, documentation and comments now use neutral wording for public use.
- The README says up front that a session already on Fable may still use it as an advisor.

## 0.1.3 (2026-12-19)

### Fixed

- Replies and complaints such as "go", "do both", "not working" or "still no luck" no longer lower the model or effort. After a quick question, "continue" and complaints go back to the work before it.
- Security reviews, data loss, leaked secrets, permissions, live incidents and instructions with several parts are recognised far more often as critical.
- Passing tests no longer count as failures because of words in their names or output.
- Fewer failing tests than the best run so far counts as progress, not as a failed fix.
- Pasted logs, stack traces, code and data no longer decide the route.
- A shell command with many unfinished heredocs no longer takes seconds to read.

### Added

- A prompt typed while Claude works can raise the rest of that turn. It never lowers it.
- A quick task goes straight to Haiku low when that costs less than staying on a warm cache.
- Checks run through Laravel Sail, Docker and Docker Compose, kubectl, DDEV, Lando, `npx`, `uv`, `poetry`, `bundle exec` and pnpm, npm, yarn or bun workspaces.
- `/route` shows tokens written to the cache and Claude Code's own cost estimate. It now counts compaction and other plugins' model calls.
- Fable: subagents that would inherit it start on the routed model, other plugins' model calls are moved off it, and a session that starts, resumes or is switched onto it shows a warning.
- `scripts/evaluate.mjs` and four new sets of labelled prompts.

### Changed

- The route and token counts of a session that is open during the update start again.

## 0.1.2 and earlier

Released before this file existed.
