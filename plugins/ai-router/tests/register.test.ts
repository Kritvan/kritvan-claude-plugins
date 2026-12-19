import { describe, expect, mock, test, type Engine } from 'claude-code/testing'
import type { On, TurnStepInput } from 'claude-code'

type Sent = { model: string; effort: unknown }

const LIMITS = 'ai-router permits only Haiku, Sonnet and Opus.'

const USAGE = {
  input_tokens: 10,
  output_tokens: 20,
  cache_read_input_tokens: 300,
  cache_creation_input_tokens: 4_000,
}

/** Stands in for the engine beneath the plugin and records what reaches it. */
const engine = (
  on: On,
  {
    model = 'claude-sonnet-5-5',
    isBroken = false,
    note = undefined as string | undefined,
    isWarm = false,
    context = undefined as number | undefined,
    ttl = '5m' as '5m' | '1h',
    expiresAt = undefined as number | undefined,
    usd = undefined as number | undefined,
    isRefusing = false,
  } = {},
) => {
  const seen = {
    sent: [] as Sent[],
    status: [] as (string | undefined)[],
    log: [] as string[],
    toasts: [] as string[],
    toolResult: { result: {}, text: 'ok' } as Record<string, unknown>,
  }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.model', () => {
    if (isBroken) throw new Error('no session')
    return { value: model }
  })
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { window: 1_000_000, tokens: context ?? (isWarm ? 100_000 : 0) },
      rateLimits: [],
      promptCache: { isWarm, ttl, ...(expiresAt === undefined ? {} : { expiresAt }) },
      ...(usd === undefined ? {} : { cost: { usd } }),
    },
  }))
  on('command.register', () => ({ value: { command: 'route' } }))
  on('ui.status', (_, e) => {
    seen.status.push(e.text)
    return { value: undefined }
  })
  on('ui.log', (_, e) => {
    seen.log.push(e.text)
    return { value: undefined }
  })
  on('ui.toast', (_, e) => {
    seen.toasts.push(e.text)
    return { value: undefined }
  })
  on('prompt.submit', (_, e) => (isRefusing ? { drop: 'refused' } : { text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: note ?? e.answer }))
  on('tool.call', () => seen.toolResult as { result: unknown })
  on('turn.step', async function* (_, e) {
    seen.sent.push({ model: e.model, effort: e.effort })
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'end_turn' as const,
      usage: { ...USAGE, model: e.model },
    }
  })

  return seen
}

const step = async ($: Engine, e: Partial<TurnStepInput> = {}) => {
  const stream = $.turn.step({
    turnId: 't',
    index: 0,
    model: 'claude-sonnet-5-5',
    effort: 'medium',
    messageCount: 1,
    ...e,
  })
  for await (const _ of stream) {
    // Read to the end: the result settles once the stream is drained.
  }
  return stream.result
}

const ask = async ($: Engine, text: string, e: Partial<TurnStepInput> = {}) => {
  await $.turn.start({ text, turnId: 't' })
  await step($, e)
}

const SUMMARY = { role: 'user' as const, text: 'summary', toolUses: [] }

/** Another plugin that calls a model by itself: /other <models>. */
const other = {
  name: 'other',
  register(on: On) {
    on('command.run', { command: 'other' }, async ($, e) => {
      for (const model of e.args.split(' ')) await $.model.complete({ model, prompt: 'x' })
      return { text: 'done' }
    })
  },
}

const runOther = ($: Engine, args: string) =>
  $.command.run({
    command: 'other',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 80 },
  } as Parameters<Engine['command']['run']>[0])

/** Answers those calls and records the models they reach. */
const completions = (on: On) => {
  const asked: string[] = []
  on('model.complete', (_, e) => {
    asked.push(e.model)
    return { value: { isAnswered: true as const, text: '', usage: USAGE, model: `claude-${e.model}-5-5` } }
  })

  return asked
}

const compact = ($: Engine) =>
  $.session.compact({ trigger: 'manual', messages: [SUMMARY] } as Parameters<Engine['session']['compact']>[0])

const runRoute = ($: Engine, args: string) =>
  $.command.run({
    command: 'route',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 80 },
  } as Parameters<Engine['command']['run']>[0])

const route = async ($: Engine, args: string) => (await runRoute($, args)).text ?? ''

/** Ends a turn and returns what is shown beneath its answer. */
const finish = async ($: Engine, e: object = {}) =>
  (
    await $.turn.complete({
      turnId: 't',
      answer: 'the answer',
      durationMs: 1,
      isAborted: false,
      reason: 'answer',
      usage: { ...USAGE, model: 'claude-sonnet-5-5' },
      ...e,
    } as Parameters<Engine['turn']['complete']>[0])
  ).text

describe('routing a request', () => {
  test('the first request already uses the chosen route', async ($, on) => {
    const { sent } = engine(on)
    await ask($, 'Design the database schema for orders')
    expect(sent).toEqual([{ model: 'opus', effort: 'high' }])
  })

  test('every request of a task uses the same route', async ($, on) => {
    const { sent } = engine(on)
    await ask($, 'Refactor the entire billing module')
    await step($, { index: 1 })
    await step($, { index: 2 })
    expect(new Set(sent.map(one => `${one.model} ${one.effort}`))).toEqual(new Set(['opus medium']))
  })

  test('a second simple task in a row leaves Opus even with a warm cache', async ($, on) => {
    const { sent } = engine(on, { isWarm: true })
    await ask($, 'Refactor the entire billing module')
    await ask($, 'Why did you choose that approach?')
    await ask($, 'What is a closure?')
    await ask($, 'What is hoisting?')
    expect(sent.map(one => `${one.model} ${one.effort}`)).toEqual([
      'opus medium',
      'opus medium',
      'opus low',
      'haiku low',
    ])
  })

  test('a background notification does not change the route', async ($, on) => {
    const { sent } = engine(on)
    await ask($, 'Refactor the entire billing module')
    await $.prompt.submit({
      text: 'Task 3 finished',
      origin: { kind: 'task-notification' },
      wait: false,
    })
    await ask($, 'Task 3 finished')
    expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'medium' })
  })

  test('a model the engine fell back to is respected', async ($, on) => {
    const { sent } = engine(on)
    await ask($, 'Design the database schema', { model: 'claude-haiku-5-5', effort: 'low' })
    expect(sent).toEqual([{ model: 'claude-haiku-5-5', effort: 'low' }])
  })
})

describe('model and effort limits', () => {
  test('a Fable session at max effort is routed to Sonnet medium', async ($, on) => {
    const { sent } = engine(on, { model: 'claude-fable-5-2' })
    await ask($, 'Add a CRUD page for tags', { model: 'claude-fable-5-2', effort: 'max' })
    expect(sent).toEqual([{ model: 'sonnet', effort: 'medium' }])
  })

  test('a subagent asking for Fable at max effort gets Opus high', async ($, on) => {
    const { sent } = engine(on)
    await step($, { agentId: 'a1', model: 'claude-fable-5-2', effort: 'max' })
    expect(sent).toEqual([{ model: 'opus', effort: 'high' }])
  })

  test('a subagent asked for on Fable starts on Opus, others as asked', async ($, on) => {
    engine(on)
    const asked: (string | undefined)[] = []
    on('agent.spawn', (_, e) => {
      asked.push(e.model)
      return { model: e.model ?? 'inherit', agentId: 'a1' }
    })
    for (const model of ['fable', 'haiku', undefined]) {
      const call = { prompt: 'go', subagentType: 'general-purpose', ...(model && { model }) }
      await $.agent.spawn(call as Parameters<Engine['agent']['spawn']>[0])
    }
    expect(asked).toEqual(['opus', 'haiku', undefined])
  })

  test('still hold when the router itself fails', async ($, on) => {
    const { sent } = engine(on, { isBroken: true })
    await step($, { model: 'claude-fable-5-2', effort: 'max' })
    expect(sent).toEqual([{ model: 'opus', effort: 'high' }])
  })

  test('/model cannot move to Fable, and can move to Opus', async ($, on) => {
    engine(on)
    on('classic.PreModelSwitch', () => ({}))
    const to = (to_model: string) =>
      $.classic.PreModelSwitch({
        from_model: 'claude-sonnet-5-5',
        to_model,
        requested_model: to_model,
        source: 'command',
        context_tokens: 0,
        prompt_cache_warm: false,
        cache_ttl: '5m',
        estimated_cache_write_usd: 0,
        pricing: 'catalog',
      })
    expect(await to('claude-fable-5-2')).toMatchObject({ permissionDecision: 'deny', permissionDecisionReason: LIMITS })
    expect((await to('claude-opus-5-5')).permissionDecision).toBeUndefined()
  })
})

describe('subagents', () => {
  test('one on the session model keeps the route it started with', async ($, on) => {
    const { sent } = engine(on)
    await ask($, 'Refactor the entire billing module')
    await step($, { agentId: 'a1' })
    await ask($, 'Add a CRUD page for tags')
    await step($, { agentId: 'a1', index: 1 })
    expect(sent.map(one => one.model)).toEqual(['opus', 'opus', 'claude-sonnet-5-5', 'opus'])
  })

  test('one given another permitted model keeps it', async ($, on) => {
    const { sent } = engine(on)
    await ask($, 'Design the database schema')
    await step($, { agentId: 'a1', model: 'claude-haiku-5-5', effort: 'low' })
    expect(sent.at(-1)).toEqual({ model: 'claude-haiku-5-5', effort: 'low' })
  })
})

describe('escalation from real tool results', () => {
  const edit = ($: Engine) =>
    $.tool.call({ tool: 'Edit', file_path: '/a.ts', old_string: 'a', new_string: 'b' })
  const runTests = ($: Engine) => $.tool.call({ tool: 'Bash', command: 'npm test' })

  const failFixes = async ($: Engine, seen: ReturnType<typeof engine>, text: string, times = 2) => {
    const failed = { result: 'x', isError: true, text }
    seen.toolResult = failed
    await runTests($)
    for (let i = 0; i < times; i += 1) {
      seen.toolResult = { result: {}, text: 'ok' }
      await edit($)
      seen.toolResult = failed
      await runTests($)
    }
  }

  test('reaches the next request of the same turn and is logged without output', async ($, on) => {
    const seen = engine(on)
    await ask($, 'Add a CRUD page for tags')
    await failFixes($, seen, '1 failed: SECRET_VALUE')
    await step($, { index: 1 })
    expect(seen.sent.at(-1)).toEqual({ model: 'claude-sonnet-5-5', effort: 'high' })
    expect(seen.log).toEqual([
      'Sonnet · medium → Sonnet · high: tests still failing after 2 fix attempts',
    ])
  })

  test('reaches Opus when Sonnet keeps failing', async ($, on) => {
    const seen = engine(on)
    await ask($, 'Add a CRUD page for tags')
    await failFixes($, seen, '1 failed', 4)
    await step($, { index: 1 })
    expect(seen.sent.at(-1)).toEqual({ model: 'opus', effort: 'medium' })
    expect(seen.log).toHaveLength(2)
  })

  test('never happens for permission, network or infrastructure failures', async ($, on) => {
    const seen = engine(on)
    await ask($, 'Add a CRUD page for tags')
    for (const text of ['needs approval', 'connect ECONNREFUSED', 'command not found: npm']) {
      await failFixes($, seen, text, 4)
    }
    await step($, { index: 1 })
    expect(seen.sent.at(-1)).toEqual({ model: 'claude-sonnet-5-5', effort: 'medium' })
    expect(seen.log).toEqual([])
  })

  test('tool results pass through untouched', async ($, on) => {
    const seen = engine(on)
    seen.toolResult = { result: 'x', isError: true, text: 'needs approval' }
    expect(await runTests($)).toMatchObject({ isError: true, text: 'needs approval' })
  })
})

describe('/route', () => {
  test('pins a route and returns to automatic', async ($, on) => {
    const { sent } = engine(on)
    await route($, 'opus xhigh ledger rewrite')
    await ask($, 'What is a closure?')
    await route($, 'auto')
    await ask($, 'What is a closure?')
    expect(sent).toEqual([
      { model: 'opus', effort: 'xhigh' },
      { model: 'haiku', effort: 'low' },
    ])
  })

  test('a refused override changes nothing', async ($, on) => {
    const { sent } = engine(on)
    expect(await route($, 'fable high')).toContain(LIMITS)
    expect(await route($, 'opus max')).toContain('ai-router does not use max effort.')
    await ask($, 'Add a CRUD page for tags')
    expect(sent).toEqual([{ model: 'claude-sonnet-5-5', effort: 'medium' }])
  })

  test('status shows the route, why, and tokens per model', async ($, on) => {
    engine(on)
    await ask($, 'Add a CRUD page for tags')
    await ask($, 'Design the database schema')
    await step($, { index: 1 })
    const text = await route($, '')
    expect(text).toContain('Opus · high (automatic): critical task')
    expect(text).toContain('claude-sonnet-5-5: 1 request, 4,310 in (300 cached), 20 out')
    expect(text).toContain('opus: 2 requests, 8,620 in (600 cached), 40 out')
    expect(text).toContain('Escalations: none')
  })
})

describe('what /route leaves for the model', () => {
  test('a note that it is done, and none of its output', async ($, on) => {
    engine(on)
    for (const args of ['', 'status', 'opus high', 'auto', 'fable']) {
      const { text, context, isTextDisplayOnly } = await runRoute($, args)
      expect(isTextDisplayOnly, args).toBe(true)
      expect(context, args).toHaveLength(1)
      expect(context?.[0], args).toContain('needs no reply')
      expect(context?.[0], args).not.toContain(text)
    }
  })
})

describe('the line beneath each response', () => {
  test('shows model, effort and reason after every response', async ($, on) => {
    engine(on)
    await ask($, 'Add a CRUD page for tags')
    expect(await finish($)).toBe('Sonnet · medium: normal development')
    await ask($, 'Design the database schema')
    expect(await finish($, { usage: { ...USAGE, model: 'claude-opus-5-5' } })).toBe('Opus · high: critical task')
    await ask($, 'continue')
    expect(await finish($, { usage: { ...USAGE, model: 'claude-opus-5-5' } })).toBe('Opus · high: critical task')
  })

  test('names the model that really answered when Claude Code chose another', async ($, on) => {
    engine(on)
    await ask($, 'Add a CRUD page for tags')
    expect(await finish($, { usage: { ...USAGE, model: 'claude-haiku-5-5' } })).toBe(
      'Haiku: chosen by Claude Code, not ai-router',
    )
  })

  test("keeps another plugin's note", async ($, on) => {
    engine(on, { note: 'TL;DR' })
    await ask($, 'Add a CRUD page for tags')
    expect(await finish($)).toBe('TL;DR\nSonnet · medium: normal development')
  })

  test('is left out for subagents, interruptions and errors', async ($, on) => {
    engine(on)
    for (const e of [{ agentId: 'a1' }, { reason: 'aborted', isAborted: true }, { reason: 'error' }]) {
      expect(await finish($, e)).toBe('the answer')
    }
  })
})

describe('what the person sees', () => {
  test('the status line shows model, effort and reason, never the prompt', async ($, on) => {
    const seen = engine(on)
    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
    await ask($, 'Review the payment flow for ACME-SECRET')
    expect(seen.status.at(0)).toBe('Sonnet · medium: default')
    expect(seen.status.at(-1)).toBe('Opus · high: critical task')
    expect(JSON.stringify([seen.status, seen.log, await route($, '')])).not.toContain('ACME')
  })
})

describe('configuration', () => {
  test('failed_fixes changes when it escalates', { options: { failed_fixes: 1 } }, async ($, on) => {
    const seen = engine(on)
    seen.toolResult = { result: 'x', isError: true, text: '1 failed' }
    await $.tool.call({ tool: 'Bash', command: 'npm test' })
    seen.toolResult = { result: {}, text: 'ok' }
    await $.tool.call({ tool: 'Write', file_path: '/a.ts', content: '' })
    seen.toolResult = { result: 'x', isError: true, text: '1 failed' }
    await $.tool.call({ tool: 'Bash', command: 'npm test' })
    expect(seen.log).toEqual(['Sonnet · medium → Sonnet · high: tests still failing after 1 fix attempt'])
  })
})

describe('escalation uses exit codes and progress', () => {
  const edit = ($: Engine) => $.tool.call({ tool: 'Edit', file_path: '/a.ts', old_string: 'a', new_string: 'b' })

  test('a passing run whose test names mention errors never escalates', async ($, on) => {
    const seen = engine(on)
    for (let i = 0; i < 5; i += 1) {
      seen.toolResult = { result: {}, text: 'ok' }
      await edit($)
      seen.toolResult = { result: {}, text: 'shows 2 errors when invalid\nTests: 10 passed' }
      await $.tool.call({ tool: 'Bash', command: i % 2 ? 'npm test' : 'npm test | tail -20' })
    }
    expect(seen.log).toEqual([])
  })

  test('fewer failures each time is progress', async ($, on) => {
    const seen = engine(on)
    for (const left of [40, 20, 5, 1]) {
      seen.toolResult = { result: 'x', isError: true, text: `Exit code 1\n${left} failed` }
      await $.tool.call({ tool: 'Bash', command: 'npm test' })
      seen.toolResult = { result: {}, text: 'ok' }
      await edit($)
    }
    expect(seen.log).toEqual([])
  })
})

describe('restriction gaps', () => {
  test('a subagent that inherits its model is left alone', async ($, on) => {
    engine(on)
    let asked: string | undefined
    on('agent.spawn', (_, e) => {
      asked = e.model
      return { model: 'x', agentId: 'a1' }
    })
    const call = { prompt: 'go', subagentType: 'x', model: 'inherit' }
    await $.agent.spawn(call as Parameters<Engine['agent']['spawn']>[0])
    expect(asked).toBe('inherit')
  })

  test('a Fable session does not compact on Fable, others compact as usual', async ($, on) => {
    engine(on, { model: 'claude-fable-5-2' })
    on('session.compact', () => ({ messages: [] }))
    const result = await $.session.compact({ trigger: 'manual', messages: [] } as Parameters<Engine['session']['compact']>[0])
    expect(result.skip).toBe(`${LIMITS} Run /model sonnet, then /compact.`)
  })
})

describe('a prompt typed while a turn runs', () => {
  type Prompt = Parameters<Engine['prompt']['submit']>[0]
  const type = ($: Engine, text: string, e: object = {}) =>
    $.prompt.submit({ text, wait: false, turnId: 't', origin: { kind: 'composer' }, ...e } as Prompt)

  test('raises the rest of that turn when it is more serious', async ($, on) => {
    const { sent } = engine(on)
    await ask($, 'Add a CRUD page for tags')
    await type($, 'stop, production is down and customers cannot pay')
    await step($, { index: 1 })
    expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'high' })
  })

  test('never lowers it', async ($, on) => {
    const { sent } = engine(on)
    await ask($, 'Design the database schema for orders')
    await type($, 'what is a closure?')
    await type($, 'also add a CRUD page for tags')
    await step($, { index: 1 })
    expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'high' })
  })

  test('a complaint escalates once, also when it then starts its own turn', async ($, on) => {
    const { sent, log } = engine(on)
    await ask($, 'Add a CRUD page for tags')
    await type($, 'still not working')
    await step($, { index: 1 })
    expect(sent.at(-1)).toEqual({ model: 'claude-sonnet-5-5', effort: 'high' })
    await ask($, 'still not working')
    expect(sent.at(-1)).toEqual({ model: 'claude-sonnet-5-5', effort: 'high' })
    expect(log).toHaveLength(1)
  })

  test('the same complaint typed again later counts again', async ($, on) => {
    const { sent } = engine(on)
    await ask($, 'Add a CRUD page for tags')
    await type($, 'still not working')
    await type($, 'still not working', { turnId: undefined })
    await ask($, 'still not working')
    expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'medium' })
  })

  test('one that waits its turn, a command, or a message from a program changes nothing yet', async ($, on) => {
    const { sent } = engine(on)
    await ask($, 'Add a CRUD page for tags')
    const text = 'production is down'
    await type($, text, { wait: true })
    await type($, text, { isMeta: true })
    await type($, text, { origin: { kind: 'task-notification' } })
    await type($, text, { origin: { kind: 'peer', name: 'x' } })
    await step($, { index: 1 })
    expect(sent.at(-1)).toEqual({ model: 'claude-sonnet-5-5', effort: 'medium' })
  })

  test('one that another hook refused changes nothing', async ($, on) => {
    const { sent } = engine(on, { isRefusing: true })
    await ask($, 'Add a CRUD page for tags')
    await type($, 'production is down')
    await step($, { index: 1 })
    expect(sent.at(-1)).toEqual({ model: 'claude-sonnet-5-5', effort: 'medium' })
  })
})

describe('a quick task while a larger model has a warm cache', () => {
  const NOW = 1_000_000_000
  const MINUTE = 60_000

  test('goes straight to Haiku when that costs less', async ($, on) => {
    mock.clock(on, { now: NOW })
    const { sent } = engine(on, { isWarm: true, context: 50_000, ttl: '1h', expiresAt: NOW + 58 * MINUTE })
    await ask($, 'Refactor the entire billing module')
    await ask($, 'What is a closure?')
    expect(sent.at(-1)).toEqual({ model: 'haiku', effort: 'low' })
  })

  test('stays when the cache would be lost before the work goes on', async ($, on) => {
    mock.clock(on, { now: NOW })
    const { sent } = engine(on, { isWarm: true, context: 50_000, ttl: '1h', expiresAt: NOW + 5 * MINUTE })
    await ask($, 'Refactor the entire billing module')
    await ask($, 'What is a closure?')
    expect(sent.at(-1)).toEqual({ model: 'opus', effort: 'low' })
  })
})

describe('Fable wherever a hook can reach', () => {
  type Spawn = Parameters<Engine['agent']['spawn']>[0]
  const spawned = (on: On) => {
    const asked: (string | undefined)[] = []
    on('agent.spawn', (_, e) => {
      asked.push(e.model)
      return { model: e.model ?? 'inherit', agentId: 'a1' }
    })
    return asked
  }

  test('a subagent of a Fable parent starts on the routed model', async ($, on) => {
    engine(on, { model: 'claude-fable-5-2' })
    const asked = spawned(on)
    await ask($, 'Add a CRUD page for tags', { model: 'claude-fable-5-2' })
    for (const model of [undefined, 'inherit', 'haiku']) {
      await $.agent.spawn({ prompt: 'go', subagentType: 'x', parentModel: 'claude-fable-5-2', ...(model && { model }) } as Spawn)
    }
    expect(asked).toEqual(['sonnet', 'sonnet', 'haiku'])
  })

  test('a subagent of a permitted parent is left alone', async ($, on) => {
    engine(on)
    const asked = spawned(on)
    await $.agent.spawn({ prompt: 'go', subagentType: 'x', parentModel: 'claude-opus-5-5' } as Spawn)
    expect(asked).toEqual([undefined])
  })

  test("a plugin's own model call cannot use it", { plugins: [other] }, async ($, on) => {
    engine(on)
    const asked = completions(on)
    await runOther($, 'claude-fable-5-2 haiku')
    expect(asked).toEqual(['opus', 'haiku'])
  })

  test('a session that starts on it is told what to do', async ($, on) => {
    const { toasts } = engine(on, { model: 'claude-fable-5-2' })
    await $.session.start({ cwd: '/x', surface: 'terminal', isInteractive: true })
    expect(toasts).toEqual([
      `${LIMITS} This session uses another model, so its requests go to a permitted one. Run /model sonnet to switch.`,
    ])
  })

  test('a permitted session starts without a warning', async ($, on) => {
    const { toasts } = engine(on)
    await $.session.start({ cwd: '/x', surface: 'terminal', isInteractive: true })
    expect(toasts).toEqual([])
  })

  test('a switch that nobody asked for is reported', async ($, on) => {
    const { toasts } = engine(on)
    on('classic.PostModelSwitch', () => ({}))
    const to = (to_model: string, source: 'resume' | 'auto') =>
      $.classic.PostModelSwitch({
        from_model: 'claude-sonnet-5-5',
        to_model,
        requested_model: null,
        source,
        context_tokens: 0,
        prompt_cache_warm: false,
        cache_ttl: '5m',
        estimated_cache_write_usd: 0,
        pricing: 'catalog',
      })
    await to('claude-opus-5-5', 'auto')
    expect(toasts).toEqual([])
    await to('claude-fable-5-2', 'resume')
    expect(toasts.join()).toContain('/model sonnet')
  })

  test('compaction stops when the session model cannot be read', async ($, on) => {
    engine(on, { isBroken: true })
    let isRun = false
    on('session.compact', () => {
      isRun = true
      return { messages: [SUMMARY] }
    })
    expect((await compact($)).skip).toContain('/compact')
    expect(isRun).toBe(false)
  })
})

describe('token counts', () => {
  test('show what was written to the cache, and merge both spellings of a model', async ($, on) => {
    engine(on, { model: 'claude-opus-5-5' })
    await step($, { agentId: 'a1', model: 'claude-sonnet-5-5[1m]' })
    await step($, { agentId: 'a2', model: 'claude-sonnet-5-5' })
    const text = await route($, '')
    expect(text).toContain('claude-sonnet-5-5: 2 requests, 8,620 in (600 cached), 40 out, 8,000 written to cache')
    expect(text).not.toContain('[1m]')
  })

  test('include requests made while the router itself fails', async ($, on) => {
    engine(on, { isBroken: true })
    await step($, { model: 'claude-sonnet-5-5' })
    expect(await route($, '')).toContain('claude-sonnet-5-5: 1 request')
  })

  test("include compaction and plugins' own calls", { plugins: [other] }, async ($, on) => {
    engine(on)
    on('session.compact', () => ({ messages: [SUMMARY], usage: USAGE }))
    completions(on)
    await compact($)
    await runOther($, 'haiku')
    const text = await route($, '')
    expect(text).toContain('claude-sonnet-5-5: 1 request, 4,310 in')
    expect(text).toContain('claude-haiku-5-5: 1 request, 4,310 in')
  })

  test("add Claude Code's own cost estimate when it has one", async ($, on) => {
    engine(on, { usd: 1.234 })
    await ask($, 'Add a CRUD page for tags')
    expect(await route($, '')).toContain('$1.23')
  })

  test('say nothing about cost when there is none', async ($, on) => {
    engine(on)
    await ask($, 'Add a CRUD page for tags')
    expect(await route($, '')).not.toContain('$')
  })
})
