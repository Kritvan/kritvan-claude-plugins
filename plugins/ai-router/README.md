# ai-router

Picks a Claude model and effort for each task, before the first request is sent.
It uses local rules only: no extra model calls, API keys or services. It uses
your existing Claude login and does not touch your permission settings.

It routes only to Haiku, Sonnet and Opus, at efforts up to `high`, or `xhigh` if you pin
it. It does not route to Fable or use `max` effort, and it refuses a `/model` switch to
Fable while it is on. If you need either, this plugin is not for you.

One exception is out of its reach: in a session that is already on Fable, Claude Code
may still consult Fable as an advisor, and a plugin cannot prevent that. Start sessions
on another model, or see [Enforcing the model limits](#enforcing-the-model-limits).

## Install

Needs Claude Code v2.1.352 or later.

```
/plugin install ai-router --marketplace Kritvan/kritvan-claude-plugins
```

To remove it: `/plugin uninstall ai-router@kritvan-marketplace`.

## Routes

| Task | Route |
|---|---|
| Questions, grammar, commit messages, short summaries, formatting, small renames | Haiku low |
| Regular development, small fixes, tests, docs, PR reviews, SQL (**default**) | Sonnet medium |
| Complex debugging | Sonnet high |
| Complex bugs, multi-module work, large refactors, performance | Opus medium |
| Architecture, database design, production issues, planning, major migrations, security, payment, auth and permission reviews | Opus high |

Unclear prompts use the default. Replies like "continue", "go" or "do both" keep the
current route, or go back to the work before a quick question. The most serious part
of a prompt decides. Pasted logs, traces, code and data are not read as the request.

A prompt typed while Claude is working can raise the rest of that turn, never lower it.

Each response ends with a line such as `ai-router: Opus · high: critical task`. The
same text is pinned under the prompt. Neither is sent to the model.

## Commands

| Command | Effect |
|---|---|
| `/route` | Show the route, the reason, tokens per model, estimated cost and escalations |
| `/route opus high` | Pin a model and effort |
| `/route haiku` | Pin a model at its usual effort |
| `/route opus xhigh <reason>` | Pin xhigh, which needs a reason |
| `/route auto` | Go back to automatic |

The output of `/route` is for you only. The model gets a short note that the
command was handled, so it does not comment on it.

`/route` refuses Fable and `max`, and `/model` refuses Fable. While the plugin is on, `/model` and
`/effort` do not change routing; use `/route`.

## Escalation

One step at a time: Haiku low, Sonnet medium, Sonnet high, Opus medium, Opus high.

It moves up when:

- the same kind of check (tests, build, lint or types) keeps failing after 2 fix attempts, or
- you say the problem is not solved, for example "still failing".

Fewer failing tests than in the best run so far is progress, not a failed fix.

It never moves up for permission, network or infrastructure failures, or while
a route is pinned. Each escalation adds a line with its reason to the transcript.

## Fewer model switches

Every model has its own prompt cache, so switching in a long chat means paying
to read it again. When a task needs a smaller model and the cache is still warm,
the router may keep the larger one at a lower effort: for one simple task, or for
up to 2 tasks in all. A second simple task in a row moves to Haiku low.

The first simple task moves to Haiku at once when list prices make that cheaper and
the larger cache has at least 45 minutes left, so the work can still go back to it.
That needs the 1-hour cache; with the 5-minute cache the rule above applies.

Questions about complex work in progress, like "why did you choose that?", keep
its model and effort and are not counted.

## Settings

Change these with `/plugin configure ai-router@kritvan-marketplace`.

| Setting | Default | Meaning |
|---|---|---|
| `failed_fixes` | 2 | Failed fix attempts before moving up |
| `switch_tokens` | 30000 | Context size up to which a move down is immediate |
| `hold_prompts` | 2 | New tasks that may keep a larger model; at most 1 simple task in a row |

## Privacy

Prompts and command output are read in memory to choose a route. They are never
stored, logged or sent anywhere.

## Enforcing the model limits

The plugin keeps every request it can reach off Fable, but it can be disabled, and
some choices are out of its reach (see Limits). To enforce the same limits across an
organization, use Claude Code
[managed settings](https://code.claude.com/docs/en/model-config):

```json
{
  "availableModels": ["opus", "sonnet", "haiku"],
  "enforceAvailableModels": true,
  "maxEffortLevel": "xhigh"
}
```

This covers the session, subagents, skills and the advisor. `maxEffortLevel`
rules out `max`.

## Tokens and cost

`/route` counts what Claude Code reports for each request, including subagents,
compaction and other plugins' calls. It cannot count interrupted requests, the
advisor, or Claude Code's own small side requests. The cost line is Claude Code's
estimate, the same as `/cost`, not a bill.

## Accuracy

On 176 new tasks written by other Claude sessions and scored once, after the rules
were final, 82% got the intended route (0.1.2: 44%). For critical tasks it was 80%
(0.1.2: 30%). Replies kept their route in 92% of cases and complaints in 90%.

So expect about one new task in five to get another route than you would choose, and
about one in twelve to stay on Opus when a smaller model would do.
Run `node scripts/evaluate.mjs` to repeat the test.

## Limits

- The rules read English. Prompts in other languages use the default.
- Rules can misjudge wording. Use `/route`, or say it is still not working.
- Custom check scripts and edits made through shell commands may not be noticed.
- In a session on Fable, requests go to a permitted model, but Claude Code may still
  offer Fable to it as an advisor, and a plugin cannot refuse that. Compaction is
  blocked there, because it would run on Fable. Run `/model sonnet`.
- A plugin cannot change the session's own model, so it can only show a
  warning when a session starts or resumes on Fable.
- A plugin cannot see which model an agent's own file names. Its requests are still
  moved to a permitted model before they are sent.
- A prompt typed while Claude works does not start a new task, so it cannot move
  that turn to a smaller model.
- The limits apply only while the plugin is on. To enforce them, use managed settings.

## Develop

```
claude plugin validate --strict plugins/ai-router
claude plugin test plugins/ai-router
```

`hooks/register.ts` is the only file that talks to Claude Code. `request.ts` takes
pasted material out of a prompt, `classify.ts` and `signals.ts` hold the wording
rules, `policy.ts` the route table, `cost.ts` the prices, `shell.ts` and `outcome.ts` read
checks and their results, and `router.ts` decides. When a prompt is misjudged, add it
to "past misclassifications" in `tests/classify.test.ts` first, then fix the rule.

## License

[MIT](LICENSE). Copyright (c) 2026 Kritvan.
