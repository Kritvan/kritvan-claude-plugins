/** The route of the current task and every way it may change. Pure: state in, state out. */

import type { CheckKind, RouterState } from '../types'
import { classify, isAbove } from './classify'
import { isCheaperToMove, type Cache } from './cost'
import type { Verdict } from './outcome'
import { TIERS, clampEffort, describe, nextRung, rank, type Effort, type Route, type Tier } from './policy'

export type { Cache, RouterState }

export type Settings = { failedFixes: number; switchTokens: number; holdPrompts: number }
/** A new state, with the line to log when the router escalated by itself. */
export type Step = { state: RouterState; escalation?: string }

const HAIKU_MAX_CONTEXT = 150_000
const KEPT_ESCALATIONS = 20
const KEPT_SCOPES = 10
/** One simple task may reuse a larger model's cache; a second in a row moves down. */
const HELD_SIMPLE_TASKS = 1

const EFFORTS: readonly Effort[] = ['low', 'medium', 'high', 'xhigh']

const isStronger = (one: Route, other: Route): boolean =>
  rank(one.model) > rank(other.model) ||
  (one.model === other.model && EFFORTS.indexOf(one.effort) > EFFORTS.indexOf(other.effort))

export const INITIAL: RouterState = {
  route: TIERS.normal.route,
  reason: 'default',
  tier: 'normal',
  isPinned: false,
  held: 0,
  simpleTasks: 0,
  isBlocked: false,
  problems: {},
  escalations: [],
}

const tierOf = ({ model, effort }: Route): Tier | undefined =>
  (Object.keys(TIERS) as Tier[]).find(
    tier => TIERS[tier].route.model === model && TIERS[tier].route.effort === effort,
  )

/** Remembers real work, so that a quick question in between does not replace it. */
const atWork = (state: RouterState): RouterState =>
  state.tier === 'simple'
    ? state
    : { ...state, work: { route: state.route, reason: state.reason, tier: state.tier } }

/** Goes back from a quick question to the work before it. */
const resume = (state: RouterState): RouterState =>
  state.tier === 'simple' && state.work ? { ...state, ...state.work, held: 0, simpleTasks: 0 } : state

const escalate = (state: RouterState, why: string): Step => {
  const route = state.isPinned ? undefined : nextRung(state.route)
  if (!route) return { state }

  const escalation = `${describe(state.route)} → ${describe(route)}: ${why}`

  return {
    state: atWork({
      ...state,
      route,
      reason: why,
      tier: tierOf(route) ?? state.tier,
      held: 0,
      simpleTasks: 0,
      escalations: [...state.escalations, escalation].slice(-KEPT_ESCALATIONS),
    }),
    escalation,
  }
}

const fit = (route: Route, { tokens }: Cache): Route =>
  route.model === 'haiku' && tokens > HAIKU_MAX_CONTEXT ? { ...route, model: 'sonnet' } : route

const raise = (state: RouterState, tier: Tier): RouterState =>
  atWork({ ...state, tier, ...TIERS[tier], held: 0, simpleTasks: 0 })

/** The user says the problem is still there, and may name a worse one. */
const complain = (state: RouterState, isBlocked: boolean, tier: Tier = 'normal'): Step => {
  const working = resume(state)
  const isWorse = isStronger(TIERS[tier].route, nextRung(working.route) ?? working.route)
  if (isWorse) return { state: raise(working, tier) }

  return isBlocked || state.isBlocked
    ? { state: working }
    : escalate(working, 'you reported it is not solved')
}

/** Routes a turn from its prompt; "" is a turn that nobody typed a prompt for. */
export const startTask = (
  state: RouterState,
  prompt: string,
  cache: Cache,
  { switchTokens, holdPrompts }: Settings,
): Step => {
  if (state.isPinned || prompt === '') return { state }

  const found = classify(prompt)
  if (found.kind === 'follow-up') return { state: found.isResuming ? resume(state) : state }
  if (found.kind === 'unsolved') return complain(state, found.isBlocked, found.tier)

  const isWorking = state.work !== undefined && state.tier !== 'simple'
  if (found.isAboutWork && isWorking && !isAbove(found.tier, state.tier)) return { state }

  const { tier } = found
  const { reason } = TIERS[tier]
  const route = fit(TIERS[tier].route, cache)
  const simpleTasks = tier === 'simple' ? state.simpleTasks + 1 : 0
  const isHeld =
    rank(route.model) < rank(state.route.model) &&
    cache.isWarm &&
    cache.tokens > switchTokens &&
    state.held < holdPrompts &&
    simpleTasks <= HELD_SIMPLE_TASKS &&
    !(tier === 'simple' && isCheaperToMove(state.route.model, route.model, cache))
  const fresh = { ...state, tier, simpleTasks, isBlocked: false, problems: {} }

  return {
    state: atWork(
      isHeld
        ? {
            ...fresh,
            route: { model: state.route.model, effort: route.effort },
            reason: `${reason}, reusing its cache`,
            held: state.held + 1,
          }
        : { ...fresh, route, reason, held: 0 },
    ),
  }
}

/**
 * A prompt typed while a turn runs reaches the model inside that turn. The running
 * task goes on, so such a prompt may raise the route and never lowers it.
 */
export const joinTask = (state: RouterState, prompt: string): Step => {
  if (state.isPinned || prompt === '') return { state }

  const found = classify(prompt)
  if (found.kind === 'follow-up') return { state }
  if (found.kind === 'unsolved') return complain(state, found.isBlocked, found.tier)

  return { state: isStronger(TIERS[found.tier].route, state.route) ? raise(state, found.tier) : state }
}

/** Files changed: the next failure of a failing check is a fix that did not work. */
export const recordEdit = (state: RouterState): RouterState => ({
  ...state,
  problems: Object.fromEntries(
    Object.entries(state.problems).map(([kind, problem]) => [kind, { ...problem, isEdited: true }]),
  ),
})

export const recordCheck = (
  state: RouterState,
  kind: CheckKind,
  verdict: Verdict,
  { failedFixes: limit }: Settings,
  failures?: number,
  scope = '',
): Step => {
  if (verdict === 'blocked') return { state: { ...state, isBlocked: true } }

  const { [kind]: problem, ...others } = state.problems
  const seen = { ...state, isBlocked: false }
  if (verdict === 'passed') return { state: { ...seen, problems: others } }

  // Counts compare only between runs of the same check, and only with the best one:
  // a smaller selection, or going up and back, is not progress.
  const best = problem?.fewest[scope]
  const isProgress = failures !== undefined && best !== undefined && failures < best
  const failedFixes = problem && !isProgress ? problem.failedFixes + (problem.isEdited ? 1 : 0) : 0
  const isEnough = failedFixes >= limit
  const fewest =
    failures === undefined
      ? (problem?.fewest ?? {})
      : { ...problem?.fewest, [scope]: Math.min(failures, best ?? failures) }
  const next: RouterState = {
    ...seen,
    problems: {
      ...others,
      [kind]: {
        failedFixes: isEnough ? 0 : failedFixes,
        isEdited: false,
        fewest: Object.fromEntries(Object.entries(fewest).slice(-KEPT_SCOPES)),
      },
    },
  }

  return isEnough
    ? escalate(next, `${kind} still failing after ${limit} fix attempt${limit === 1 ? '' : 's'}`)
    : { state: next }
}

export const pin = (state: RouterState, route: Route): RouterState => ({
  ...state,
  route,
  reason: 'set with /route',
  isPinned: true,
  held: 0,
  simpleTasks: 0,
})

/** Back to automatic: the next task is classified, and a manual `xhigh` ends here. */
export const unpin = (state: RouterState): RouterState => ({
  ...state,
  route: { ...state.route, effort: clampEffort(state.route.effort) ?? 'medium' },
  reason: 'automatic from the next task',
  isPinned: false,
})
