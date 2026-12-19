# kritvan-claude-plugins

`kritvan-marketplace`, the Claude Code plugin marketplace of Kritvan.

| Plugin | What it does |
|---|---|
| [ai-router](plugins/ai-router/README.md) | Picks the smallest permitted Claude model and effort for each task, and shows why. |

## Install

You need Claude Code v2.1.352 or later and read access to this repository on GitHub.

```
/plugin install ai-router --marketplace Kritvan/kritvan-claude-plugins
```

Answer `y` to add the marketplace, then choose a scope. From a shell:

```
claude plugin marketplace add Kritvan/kritvan-claude-plugins
claude plugin install ai-router@kritvan-marketplace
```

To try a local copy for one session: `claude --plugin-dir plugins/ai-router`.

## Layout

```
.claude-plugin/marketplace.json   the list of plugins
plugins/<name>/                   one plugin, independent of the others
  .claude-plugin/plugin.json      its name, version and settings
  README.md
  tests/
scripts/check.sh                  validates and tests everything
scripts/evaluate.mjs              measures ai-router on labelled prompts
docs/superpowers/                 designs and plans
```

## Add a plugin

1. Create `plugins/<name>/` with its own `.claude-plugin/plugin.json` and version. Do not import from another plugin.
2. Add an entry to `.claude-plugin/marketplace.json` with `"source": "./plugins/<name>"`.
3. Add a README, and tests if it has code.
4. Run `scripts/check.sh`. It finds new plugins by itself.

Raise a plugin's `version` and update its `CHANGELOG.md` whenever you change it.
