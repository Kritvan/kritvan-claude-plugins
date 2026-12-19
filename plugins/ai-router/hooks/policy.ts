/** The routes: which models and efforts are used, and how far a route may go. */

import type { Effort, Model, Route, Tier } from '../types'

export type { Effort, Model, Route, Tier }

export const TIERS: Record<Tier, { route: Route; reason: string }> = {
  simple: { route: { model: 'haiku', effort: 'low' }, reason: 'simple task' },
  normal: { route: { model: 'sonnet', effort: 'medium' }, reason: 'normal development' },
  debug: { route: { model: 'sonnet', effort: 'high' }, reason: 'complex debugging' },
  complex: { route: { model: 'opus', effort: 'medium' }, reason: 'complex development' },
  critical: { route: { model: 'opus', effort: 'high' }, reason: 'critical task' },
}

const MODELS: readonly Model[] = ['haiku', 'sonnet', 'opus']
const USUAL_EFFORT: Record<Model, Effort> = { haiku: 'low', sonnet: 'medium', opus: 'medium' }
const LONG_CONTEXT = '[1m]'

export const rank = (model: Model): number => MODELS.indexOf(model)

export const LABELS: Record<Model, string> = { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus' }

export const describe = ({ model, effort }: Route): string => `${LABELS[model]} · ${effort}`

/** The permitted family an id or alias belongs to; undefined when not permitted. */
export const familyOf = (id: string): Model | undefined =>
  /fable/i.test(id)
    ? undefined
    : MODELS.find(model => new RegExp(`(?:^|[^a-z])${model}(?![a-z])`, 'i').test(id))

const withContextOf = (model: Model, sessionId: string): string =>
  model !== 'haiku' && sessionId.endsWith(LONG_CONTEXT) ? `${model}${LONG_CONTEXT}` : model

/** What to send for a routed model, keeping the session's own id where it fits. */
export const modelFor = (model: Model, sessionId: string): string =>
  familyOf(sessionId) === model ? sessionId : withContextOf(model, sessionId)

/** A permitted id as it is; Fable lands on the highest permitted model. */
export const clampModel = (id: string): string =>
  familyOf(id) ? id : withContextOf(/fable/i.test(id) ? 'opus' : 'sonnet', id)

/** Caps an effort nobody pinned: `xhigh` needs a manual reason, `max` is never used. */
export const clampEffort = (effort: string | number | undefined): Effort | undefined => {
  if (effort === undefined) return undefined
  if (effort === 'low' || effort === 'medium' || effort === 'high') return effort

  return effort === 'xhigh' || effort === 'max' ? 'high' : 'medium'
}

/** One step up: effort first, then the model. Undefined at the top. */
export const nextRung = ({ model, effort }: Route): Route | undefined => {
  if (model === 'haiku') return TIERS.normal.route
  if (effort === 'low') return { model, effort: 'medium' }
  if (effort === 'medium') return { model, effort: 'high' }

  return model === 'sonnet' ? TIERS.complex.route : undefined
}

export type Override =
  | { kind: 'status' }
  | { kind: 'auto' }
  | { kind: 'pin'; route: Route }
  | { kind: 'error'; message: string }

export const PERMITTED = 'ai-router permits only Haiku, Sonnet and Opus.'

const USAGE = 'Use /route, /route auto, or /route <haiku|sonnet|opus> [low|medium|high|xhigh <reason>].'
const refuse = (why: string): Override => ({ kind: 'error', message: `${why} ${USAGE}` })

export const parseOverride = (args: string): Override => {
  const [first = 'status', second, ...why] = args.trim().toLowerCase().split(/\s+/).filter(Boolean)

  if (first === 'status' || first === 'auto') return { kind: first }

  const model = MODELS.find(one => one === first)
  if (!model) return refuse(PERMITTED)
  if (second === 'max') return refuse('ai-router does not use max effort.')

  const effort = second ?? USUAL_EFFORT[model]
  if (effort === 'xhigh') {
    if (model === 'haiku') return refuse('xhigh is not available on Haiku.')
    if (why.length === 0) return refuse('xhigh needs a reason.')
  } else if (effort !== 'low' && effort !== 'medium' && effort !== 'high') {
    return refuse('Unknown effort.')
  }

  return { kind: 'pin', route: { model, effort } }
}
