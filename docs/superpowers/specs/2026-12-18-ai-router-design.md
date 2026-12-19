# kritvan-marketplace and ai-router: design

Status: approved 2026-12-18, updated 2026-12-19 for 0.1.3. Target: Claude Code v2.1.352.

## Intent

Pick the smallest Claude model and effort that can do each task well, so the
team spends fewer tokens without losing quality. The repository is a plugin
marketplace that will hold more independent plugins later.

## Goals

- Route every prompt to one of the five company tiers before its first request.
- Keep one route for the whole task. Change it mid-task only to escalate.
- Show the model, effort and reason. Log why each automatic escalation happened.
- Add no model calls, API keys or external services.

## Non-goals

- Enforcing policy against someone who disables the plugin. That needs managed settings.
- Changing permission rules, settings files or tool results.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **Local rules in a mod (chosen)** | No tokens or delay. Can misread wording, so unclear prompts get Sonnet medium. |
| Ask Haiku to classify each prompt | Reads wording better, but adds a request and a delay to every prompt. |
| A settings hook or skill that tells Claude to switch | Cannot set the model for a request, and spends context on instructions. |

## Tiers

| Tier | Route | Examples |
|---|---|---|
| simple | Haiku low | questions, grammar, commit messages, short summaries, formatting, small renames |
| normal (default) | Sonnet medium | development, CRUD, small fixes, tests, docs, PR reviews, SQL |
| debug | Sonnet high | complex debugging |
| complex | Opus medium | complex bugs, multi-module work, large refactors, performance |
| critical | Opus high | architecture, database design, production issues, planning, migrations, security, payment, auth and permission reviews |

## Classification

- Separate the request from pasted material first: pasted blocks, fenced code, quoted
  lines, and lines that a program wrote (logs, traces, commands, data). If the person's
  own words only point at a paste ("do this:"), the words in the paste are the request.
- Read the start and end of very long prompts.
- Split the prompt into clauses and skip negated ones ("don't refactor").
- Signals are actions, not topics. "Rename the payment button" is simple;
  "review the payment flow" is critical.
- A question is read whole, so "let and const" is one subject and not two tasks.
  A general question is simple even when its topic is serious ("What is SQL
  injection?"), unless it asks for advice, is about this project, or is followed
  by an instruction.
- The highest clause wins. A prompt is simple only if every clause is simple.
- No signal means Sonnet medium.
- Short follow-ups ("continue", "go", "do both") keep the current route. After a quick
  question, "continue" and complaints go back to the route of the work before it.
- So do questions, answers and instructions that point back at the work ("why did you
  choose that?", "use the second one", "make it shorter"), unless they name something
  more serious than the work itself.
- A complaint that names something more serious takes that route at once.
- A prompt typed during a turn joins that turn. It may raise the route, never lower it.

## Escalation

Ladder: Haiku low, Sonnet medium, Sonnet high, Opus medium, Opus high. It stops there.

A step up needs a verified problem:

- A test, build, lint or type check fails, Claude edits files, and the same kind
  of check fails again. Two failed fixes (configurable) move up one step. The
  first failure is only a baseline, so writing a failing test first costs nothing.
- Or the user says the problem is still there.

These never escalate: permission, network and infrastructure failures,
interrupted commands, and errors from anything that is not a check. If an output
shows both a failed test and, say, a refused connection, it counts as
infrastructure. This errs towards the cheaper model.

The number of failing tests is compared with the fewest so far for the same check.
Fewer is progress and starts the count of failed fixes again. A run whose own summary
shows passes and no failures has passed, whatever words its output contains.

Every step up writes one transcript line with the old route, new route and
reason. The text comes from fixed phrases, never from the prompt or tool output.

## Switching cost

Each model has its own prompt cache. When a new task needs a smaller model, the
cache is warm and the context is over 30,000 tokens, the router keeps the model
for up to 2 new tasks but lowers the effort at once. Only the first of several
simple tasks in a row may be held; the second moves to Haiku low. That count
starts again when the complexity changes, but the limit of 2 still applies, so
mixed small tasks cannot hold a larger model for ever. Moves up are never delayed.
Haiku is not used above 150,000 tokens of context; Sonnet low is used instead.

The first simple task skips this hold when both are true: at list prices, writing the
context to Haiku's cache and answering there costs less than reading the larger
model's cache, and that cache has at least 45 minutes left. The second condition keeps
the work from paying to write the larger cache again. Prices are in `hooks/cost.ts`.

## Overrides and restrictions

- `/route opus high` pins a route, `/route auto` unpins, `/route` shows status.
- A pin turns off automatic escalation.
- `xhigh` is manual only, needs a reason, and is not offered on Haiku.
- `max` and any model other than Haiku, Sonnet or Opus are refused in `/route`.
- `/model` to a model that is not permitted is refused.
- Every request, including subagents', is checked again just before it is sent:
  Fable becomes Opus, other unknown models become Sonnet, `max` becomes high.
- Subagents on the session's model take the route in force when they start.
  Those given another permitted model keep it.
- A subagent that would inherit Fable starts on the routed model. Other plugins' model
  calls are moved off Fable. Compaction on Fable is refused.
- A session that starts, resumes or is switched onto Fable shows a warning.
- If a check of the model fails by itself, the stricter answer stands.

## Verified on v2.1.352

- `turn.step` can rewrite model and effort per request. Haiku answered a Sonnet
  session, and a turn moved from Sonnet to Opus between tool calls.
- `turn.start` runs before the first request and has the prompt text. A slash
  command arrives there as `<command-name>` markup.
- A failed or refused command reaches `tool.call` with `isError` and its text.

- `prompt.submit` names the running turn for a prompt typed during it, but such a
  prompt raises no `turn.start` unless it later starts a turn of its own.
- `classic.PreModelSwitch` is asked about `/model` and the picker. A resumed session or
  an automatic switch is only reported afterwards.

## What is shown

- `turn.complete` adds the model, effort and reason beneath every main response.
  If Claude Code used another model, the line says so. The line is a notice: it
  goes in no request, and `claude -p` output does not change.
- `/route` output is display only. Claude Code still sends the row that names the
  command, which then looks unanswered, so `/route` also leaves a one-line note
  that it was handled.

## Privacy

State holds routes, counters and fixed reason phrases for the session only.
Prompt text and tool output are read in memory and never stored or logged.

## Known limits

- The rules are English. Other languages get Sonnet medium.
- Checks are recognised from common commands. A custom script name may be missed.
- Edits made through shell commands do not count as fix attempts.
- `/model` and `/effort` do not change routing while the plugin is on.
- In a session on Fable, Claude Code may attach Fable as a server-side advisor before a
  mod sees the request. A mod cannot remove it. Subagents are moved off Fable when they
  start, which avoids this for them.
- A mod cannot change the session's model. `/model` can, but it saves the choice to the
  user's settings, so the plugin only asks the person to run it.
- A mod cannot see the model that an agent's own file names.
- Tokens of interrupted requests, the advisor and Claude Code's side requests are not
  reported to mods. The cost line uses Claude Code's own estimate.
- A real ban on Fable and `max` needs managed settings: `availableModels`,
  `enforceAvailableModels` and `maxEffortLevel`. See the plugin's README.

## Accuracy

Four sets of 110 prompts were written by separate Claude sessions without tools that
had not seen the rules. Two were scored, read and used to improve the rules. The other
two were scored once, after the rules were frozen: 82% of tasks on the intended route
against 44% for 0.1.2. The rules score 98% on the prompts they were tuned on, so quote
only numbers from prompts nobody has tuned on.
