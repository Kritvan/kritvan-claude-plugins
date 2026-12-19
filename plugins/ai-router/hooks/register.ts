/** The only file that touches Claude Code: it feeds events to the router and applies its route. */

import { atom, read, update } from 'claude-code'
import type { EngineInterface, PluginOptions, Register } from 'claude-code'

import type { Route } from '../types'
import { failureCount, judge, readCheck, type Outcome } from './outcome'
import { clampEffort, clampModel, describe, familyOf, modelFor, parseOverride } from './policy'
import { addUsage, bare, report, responseLine, statusLine, type Usage } from './report'
import { INITIAL, joinTask, pin, recordCheck, recordEdit, startTask, unpin } from './router'
import type { Cache, RouterState, Settings, Step } from './router'

// Change a tag when that value's fields change: a reload keeps what older code stored.
const router = atom({ plugin: 'ai-router', key: 'router' } as const, INITIAL, { shape: 'router-4' })
const tokens = atom({ plugin: 'ai-router', key: 'tokens' } as const, {}, { shape: 'tokens-2' })

/**
 * The model is sent the row that names the command even when its output is for the
 * person alone. Without this it reads as a request that nobody answered.
 */
const ROUTE_NOTE =
  'The user ran /route, a local command. ai-router has already answered it on screen. It needs no reply, action or mention.'

const PERMITTED = 'Company policy permits only Haiku, Sonnet and Opus.'
const NOT_PERMITTED = `${PERMITTED} This session is on another model. ai-router sends its requests to a permitted one; run /model sonnet to leave it.`

/** Who can send a prompt that is a person's: a notice or another program's message is not. */
const PEOPLE: readonly string[] = ['composer', 'bridge', 'sdk', 'channel', 'slack-ping']

const EDIT_TOOLS: readonly string[] = ['Edit', 'Write', 'NotebookEdit']

const atLeast = (value: unknown, least: number, fallback: number): number =>
  typeof value === 'number' && value >= least ? value : fallback

const settingsFrom = (options: PluginOptions): Settings => ({
  failedFixes: atLeast(options.failed_fixes, 1, 2),
  switchTokens: atLeast(options.switch_tokens, 0, 30_000),
  holdPrompts: atLeast(options.hold_prompts, 0, 2),
})

/** Applies a change, shows the new route and logs the reason for an escalation. */
async function change($: EngineInterface, step: (state: RouterState) => Step) {
  let escalation: string | undefined
  const state = await update($, router, before => {
    const after = step(before)
    escalation = after.escalation
    return after.state
  })
  $.ui.status(statusLine(state))
  if (escalation) $.ui.log(escalation)

  return state
}

const count = ($: EngineInterface, model: string, usage: Usage) =>
  update($, tokens, all => addUsage(all, model, usage))

/** The context and what is left of its cache, on which a move to a smaller model depends. */
async function cacheOf($: EngineInterface): Promise<Cache> {
  const { context, promptCache } = await $.session.usage()
  const cache = { tokens: context.tokens ?? 0, isWarm: promptCache?.isWarm ?? false }
  if (promptCache?.expiresAt === undefined) return cache

  return { ...cache, ttl: promptCache.ttl, leftMs: promptCache.expiresAt - (await $.clock.now()) }
}

/** The last gate before a request: whatever asked for it, policy holds. */
const permitted = <E extends { model: string; effort?: string | number }>(e: E) => ({
  ...e,
  model: clampModel(e.model),
  ...(e.effort === undefined ? {} : { effort: clampEffort(e.effort) }),
})

export const register: Register = (on, options) => {
  const settings = settingsFrom(options)
  /** The route each running subagent started with. */
  const agentRoutes = new Map<string, Route>()
  /** A background task's notice, which starts a turn but is not a new task. */
  let notice: string | undefined
  /** A complaint that already raised the running turn. If it then starts its own, it counts once. */
  let counted: string | undefined

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'route',
      description: 'Show or set the model and effort that ai-router uses',
      argumentHint: '[auto | haiku|sonnet|opus [low|medium|high|xhigh <reason>]]',
    })
    $.ui.status(statusLine(await read($, router)))
    if (!familyOf(await $.session.model())) $.ui.toast(NOT_PERMITTED)

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.origin?.kind === 'task-notification') notice = e.text
    const isJoining = e.turnId !== undefined && !e.wait
    if (!isJoining) counted = undefined

    const entered = await next(e)
    const { text } = entered
    const isPerson = PEOPLE.includes(e.origin?.kind) && !e.isMeta && e.command === undefined
    if (!isJoining || !isPerson || text === undefined) return entered

    await change($, state => {
      const step = joinTask(state, text)
      if (step.escalation) counted = text
      return step
    })

    return entered
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)

    const prompt = e.text === notice || e.text === counted ? '' : e.text
    notice = undefined
    counted = undefined
    const cache = await cacheOf($)
    await change($, state => startTask(state, prompt, cache, settings))

    return next(e)
  })

  // Claude Code prepares a request for the model it was asked for, and may attach that
  // model as an advisor. So a subagent has to start on a permitted one. Whether the
  // agent's own definition names a model cannot be seen here, so one that may inherit
  // Fable starts on the routed model.
  on('agent.spawn', async ($, e, next) => {
    const isOpen = e.model === undefined || e.model === 'inherit'
    if (!isOpen) return next({ ...e, model: clampModel(e.model ?? '') })
    if (e.parentModel === undefined || familyOf(e.parentModel)) return next(e)

    return next({ ...e, model: (await read($, router)).route.model })
  }).catch(($, e, next) => {
    const asked = e.model === undefined || e.model === 'inherit' ? e.parentModel : e.model

    return next(asked === undefined || familyOf(asked) ? e : { ...e, model: clampModel(asked) })
  })

  // A plugin's own call to a model: not a task to route, only held to policy and counted.
  on('model.complete', async ($, e, next) => {
    const done = await next({ ...e, model: clampModel(e.model) })
    const answer = done.value
    if (answer?.isAnswered) await count($, answer.model ?? clampModel(e.model), answer.usage)

    return done
  }).catch(($, e, next) => next({ ...e, model: clampModel(e.model) }))

  on('turn.step', async function* ($, e, next) {
    // A request that is not on the session's model was put there on purpose: by an
    // agent's or skill's own setting, or by the engine's fallback. Only check it.
    let route: Route | undefined
    if (bare(e.model) === bare(await $.session.model())) {
      route = (e.agentId && agentRoutes.get(e.agentId)) || (await read($, router)).route
      if (e.agentId) agentRoutes.set(e.agentId, route)
    }

    const response = yield* next(
      route ? { ...e, model: modelFor(route.model, e.model), effort: route.effort } : permitted(e),
    )
    if (response.usage) await count($, response.usage.model, response.usage)

    return response
  }).catch(async function* ($, e, next) {
    const isSent = next.called
    const response = yield* next(permitted(e))
    if (!isSent && response.usage) await count($, response.usage.model, response.usage)

    return response
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    if (e.agentId !== undefined) {
      agentRoutes.delete(e.agentId)
      return done
    }
    if (e.reason === 'aborted' || e.reason === 'error') return done

    // Text that differs from the answer is shown beneath it and goes in no request.
    const line = responseLine(await read($, router), e.usage?.model)

    return { ...done, text: done.text === e.answer ? line : `${done.text}\n${line}` }
  })

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (e.agentId !== undefined) return ran

    if (EDIT_TOOLS.includes(e.tool)) {
      if (ran.deny === undefined && !ran.isError) await update($, router, recordEdit)
    } else if (e.tool === 'Bash' && !e.run_in_background) {
      const check = readCheck(e.command)
      if (check) {
        const outcome = ran as Outcome
        const verdict = judge(outcome, check.isLast)
        const failures = failureCount(outcome.text)
        await change($, state => recordCheck(state, check.kind, verdict, settings, failures, check.scope))
      }
    }

    return ran
  })

  // Compaction runs on the session's own model, which no hook can change.
  on('session.compact', async ($, e, next) => {
    const model = await $.session.model()
    if (!familyOf(model)) return { skip: `${PERMITTED} Run /model sonnet, then /compact.` }

    const done = await next(e)
    if (done.skip === undefined && done.usage) await count($, model, done.usage)

    return done
  }).catch(($, e, next) =>
    next.called ? next(e) : { skip: 'ai-router could not check the model of this session. Run /compact again.' },
  )

  on('classic.PreModelSwitch', ($, e, next) => {
    if (!familyOf(e.to_model)) return { permissionDecision: 'deny', permissionDecisionReason: PERMITTED }
    $.ui.toast('ai-router still picks the model for each task. Use /route to pin one.')

    return next(e)
  }).catch(($, e, next) =>
    familyOf(e.to_model) ? next(e) : { permissionDecision: 'deny', permissionDecisionReason: PERMITTED },
  )

  // A resumed session or an automatic switch asks nobody: it can only be reported.
  on('classic.PostModelSwitch', ($, e, next) => {
    if (!familyOf(e.to_model)) $.ui.toast(NOT_PERMITTED)

    return next(e)
  })

  on('command.run', { command: 'route' }, async ($, e) => {
    const override = parseOverride(e.args)
    let text: string
    if (override.kind === 'error') {
      text = override.message
    } else if (override.kind === 'status') {
      const { cost } = await $.session.usage()
      text = report(await read($, router), await read($, tokens), cost?.usd)
    } else if (override.kind === 'auto') {
      await change($, state => ({ state: unpin(state) }))
      text = 'Automatic routing is on from the next task.'
    } else {
      await change($, state => ({ state: pin(state, override.route) }))
      text = `Pinned ${describe(override.route)}. Use /route auto to go back.`
    }

    return { text, context: [ROUTE_NOTE], isTextDisplayOnly: true }
  })
}
