/** Reads a command's outcome: is it a check, and did it fail because of the code? */

import type { CheckKind } from '../types'
import { commandsIn } from './shell'

export type Verdict = 'passed' | 'failed' | 'blocked'

export type Check = {
  kind: CheckKind
  /** Nothing runs after it, so the command's exit code is the check's own. */
  isLast: boolean
  /** Stands for what is checked, to compare a run only with runs of the same. */
  scope: string
}

/** Programs that are a check by themselves. */
const PROGRAMS: readonly (readonly [CheckKind, RegExp])[] = [
  ['types', /^(?:tsc|vue-tsc|mypy|pyright|phpstan|psalm)$/],
  ['lint', /^(?:eslint|stylelint|ruff|flake8|pylint|phpcs|pint|rubocop|golangci-lint|biome|clippy)$/],
  ['tests', /^(?:jest|vitest|pytest|mocha|phpunit|pest|rspec|ava|tox|nox|ctest)$/],
  ['build', /^(?:webpack|xcodebuild)$/],
]
/** Programs whose first plain word names the script or task to run. */
const RUNNERS =
  /^(?:npm|pnpm|yarn|bun|deno|composer|make|just|task|turbo|nx|lerna|rake|rails|mix|go|cargo|dotnet|swift|flutter|dart|gradlew?|mvnw?|next|vite|ng|playwright|cypress|artisan|manage\.py|node|claude)$/
const TASKS: readonly (readonly [CheckKind, RegExp])[] = [
  ['types', /^(?:type-?check|types)(?:[:_-]|$)/],
  ['lint', /^(?:lint|clippy|vet|analyze)(?:[:_-]|$)/],
  ['tests', /^(?:tests?|t|e2e|spec)(?:[:_-]|$)|^test[A-Z]|^--test$/],
  ['build', /^(?:build|compile|package|check|assemble)(?:[:_-]|$)/],
]
const CARGO_AND_MAVEN_ONLY = /^(?:check|package|compile)$/
/** Words between a runner and its task. */
const BETWEEN = /^(?:run|run-many|affected|plugin|artisan|manage\.py|exec)$/

const kindIn = (list: typeof TASKS, word: string): CheckKind | undefined =>
  list.find(([, pattern]) => pattern.test(word))?.[0]

const kindOf = (words: readonly string[]): CheckKind | undefined => {
  if (words.some(word => /^--(?:version|help)$/.test(word))) return undefined

  const names = words.map((word, at) => (at === 0 ? word.replace(/^.*\//, '') : word))
  const program = /^(?:php|python[\d.]*)$/.test(names[0] ?? '') ? names.slice(1) : names
  const [name = '', ...rest] = program
  const itself = kindIn(PROGRAMS, name)
  if (itself || !RUNNERS.test(name)) return itself

  const at = rest.findIndex(word => !BETWEEN.test(word) && (!word.startsWith('-') || word === '--test'))
  // `:app:testDebug` and `web:test` name a project before the task.
  const task = (rest[at] ?? '').replace(/^:?(?:[\w-]+:)+(?=test|lint|build|check|assemble)/, '')
  if (name === 'cypress') return task === 'run' || rest[0] === 'run' ? 'tests' : undefined
  if (CARGO_AND_MAVEN_ONLY.test(task) && !/^(?:cargo|mvnw?|make|dotnet)$/.test(name)) return undefined

  return kindIn(PROGRAMS, task) ?? kindIn(TASKS, task)
}

/** A 32-bit fingerprint: the state keeps no command text. */
const fingerprint = (text: string): string => {
  let hash = 0
  for (let i = 0; i < text.length; i += 1) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0

  return `check ${hash}`
}

const PRIORITY: readonly CheckKind[] = ['types', 'lint', 'tests', 'build']

/** The check a shell command runs, if any part of it runs one. */
export const readCheck = (command: string): Check | undefined => {
  const checks = commandsIn(command).flatMap(({ words, isLast }): Check[] => {
    const kind = kindOf(words)
    return kind ? [{ kind, isLast, scope: fingerprint(words.join(' ')) }] : []
  })

  return PRIORITY.map(kind => checks.find(check => check.kind === kind)).find(Boolean)
}

export const checkKind = (command: string): CheckKind | undefined => readCheck(command)?.kind

const BLOCKED = new RegExp(
  [
    // permission
    String.raw`permission denied|\bEACCES\b|\bEPERM\b|operation not permitted`,
    String.raw`(?:needs|requires?) (?:your )?approval|permission to use|user (?:doesn't|does not) want|interrupted by user`,
    // network
    String.raw`\bECONN(?:REFUSED|RESET|ABORTED)\b|\bENOTFOUND\b|\bETIMEDOUT\b|\bEAI_AGAIN\b|\bENETUNREACH\b`,
    String.raw`could not resolve host|connection (?:refused|reset|timed out)|network (?:error|is unreachable)`,
    String.raw`\b(?:429 too many|502 bad gateway|503 service unavailable|504 gateway)`,
    // infrastructure
    String.raw`command not found|\bENOSPC\b|no space left|\bENOMEM\b|out of memory|\bEADDRINUSE\b`,
    String.raw`cannot connect to the docker daemon|no such (?:container|service)|(?:command|request|operation) timed out`,
    String.raw`\b(?:sail|docker|container|service)\b[^\n]{0,80}\bis not running\b|missing script:`,
  ].join('|'),
  'i',
)

/** Whether a text names a permission, network or infrastructure problem. */
export const isBlockedText = (text: string): boolean => BLOCKED.test(text)

const MAX_OUTPUT = 20_000

const ends = (text: string): string =>
  text.length > 2 * MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT)}\n${text.slice(-MAX_OUTPUT)}` : text

const BAD = 'failed|failing|failures?|fail|errors?|offenses|issues'
const GOOD = 'passed|passing|pass|ok'
const NEUTRAL =
  'tests?(?: run| completed)?|specs?|examples?|runs|assertions?|expect\\(\\) calls|skipped|skips|skip|todo|pending|ignored|measured|filtered out|flaky|total|cancelled|suites?|problems?|warnings?|information(?:al)?s?|infos?|deselected|xfailed|xpassed|incomplete|risky|(?:source )?files?(?: inspected)?'
/** `2 failed`, `2 tests failed`, `1 of 3 failed`, `Failures: 2`, `failures=2` or `fail 2`. */
const COUNTED = new RegExp(
  `\\b(\\d+)(?: of \\d+)? (?:tests? |specs? )?(${BAD}|${GOOD}|${NEUTRAL})\\b|\\b(${BAD}|${GOOD}|${NEUTRAL})(?:\\s*[:=]\\s*| )(\\d+)\\b(?!\\s+[a-z])`,
  'g',
)
/** What may stand beside counts in a summary. Anything else makes the line something else. */
const DRESSING =
  /\b(?:test (?:suites|files|result)|tests?|suites|files|failed|passed|ok|found|checked|detected|ran|executed|finished|duration|time|with|out of|across|in|and|a total of|unexpected)\b|\b\d+(?:\.\d+)?\s?(?:%|ms|s|secs?|seconds?|m|mins?|minutes?)?(?![a-z\d])|[^a-z\d]+/g
const ANSI = /\u001b\[[\d;]*[A-Za-z]/g
/** `packages/web test: `, `web:test: ` and `app-1  | ` in front of a workspace's or a container's line. */
const PREFIX = /^\s*(?:\[(?:error|info|warning)\]\s+|\S+ \S+: |\S+:\S+: |\S+\s+\| )/i

type Counts = { failed: number; passed: number; isOfFiles: boolean }

const countsIn = (line: string): Counts | undefined => {
  const text = line.trim().toLowerCase()
  if (text === '' || text.length > 200 || !/\d/.test(text)) return undefined

  let failed = 0
  let passed = 0
  let found = 0
  const rest = text.replace(COUNTED, (_, before, word, wordFirst, after) => {
    const count = Number(before ?? after)
    const name: string = word ?? wordFirst
    found += 1
    if (new RegExp(`^(?:${BAD})$`).test(name)) failed += count
    else if (new RegExp(`^(?:${GOOD}|tests?.*|examples?|runs)$`).test(name)) passed += count
    return ' '
  })
  if (found === 0 || rest.replace(DRESSING, '') !== '') return undefined

  return { failed, passed, isOfFiles: /^\W*(?:test (?:suites|files)|suites|files)\b/.test(text) }
}

type Summary = { failed?: number; isPassing: boolean }

/** Adds up what the runners say in their own summary lines, never what a test is called. */
const summaryOf = (output: string): Summary => {
  const lines = output.replace(ANSI, '').split('\n')
  const counts = lines.flatMap(line => countsIn(line) ?? countsIn(line.replace(PREFIX, '')) ?? [])
  const sum = (some: readonly Counts[]) => some.reduce((all, one) => all + one.failed, 0)
  const matching = (pattern: RegExp) => lines.filter(line => pattern.test(line)).length

  const failed =
    sum(counts.filter(one => !one.isOfFiles)) ||
    sum(counts) ||
    matching(/^--- FAIL:/) ||
    matching(/\berror TS\d+:/) ||
    Number(/ \+\d+(?: ~\d+)? -(\d+): /.exec(lines.findLast(line => /^\d\d:\d\d \+/.test(line)) ?? '')?.[1] ?? 0)
  const isPassing = failed === 0 && (counts.some(one => one.passed > 0) || matching(/^ok\s+\S+\s+[\d.(]/) > 0)

  return failed > 0 || isPassing ? { failed, isPassing } : { isPassing: false }
}

/** How many failures a run reports, if its summary says so. */
export const failureCount = (text = ''): number | undefined => summaryOf(ends(text)).failed

export type Outcome = { deny?: string; isError?: boolean; text?: string }

/**
 * `failed` is the code's fault; `blocked` is the environment's and never escalates.
 * `isLast`: the exit code is the check's own, not that of a command after it.
 */
export const judge = ({ deny, isError, text = '' }: Outcome, isLast = false): Verdict => {
  if (deny !== undefined) return 'blocked'
  if (!isError && isLast) return 'passed'

  const output = ends(text)
  const { failed = 0, isPassing } = summaryOf(output)
  if (failed === 0 && (isPassing || !isError)) return 'passed'

  return isBlockedText(output) ? 'blocked' : 'failed'
}
