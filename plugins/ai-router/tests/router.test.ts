import { describe, expect, test } from 'claude-code/testing'

import type { Route } from '../hooks/policy'
import {
  INITIAL,
  joinTask,
  pin,
  recordCheck,
  recordEdit,
  startTask,
  unpin,
  type Cache,
  type RouterState,
} from '../hooks/router'

const SETTINGS = { failedFixes: 2, switchTokens: 30_000, holdPrompts: 2 }
const COLD = { tokens: 0, isWarm: false }
const WARM = { tokens: 100_000, isWarm: true }

const name = ({ model, effort }: Route) => `${model} ${effort}`
const start = (state: RouterState, text: string, cache: Cache = COLD) =>
  startTask(state, text, cache, SETTINGS).state
const on = (model: Route['model'], effort: Route['effort']): RouterState => ({
  ...INITIAL,
  route: { model, effort },
})

/** One failed fix: an edit, then the same check failing again. */
const failFix = (state: RouterState) => recordCheck(recordEdit(state), 'tests', 'failed', SETTINGS)

const failTimes = (state: RouterState, times: number) => {
  const log: string[] = []
  let now = recordCheck(state, 'tests', 'failed', SETTINGS).state
  for (let i = 0; i < times; i += 1) {
    const step = failFix(now)
    now = step.state
    if (step.escalation) log.push(step.escalation)
  }
  return { state: now, log }
}

describe('a new task', () => {
  test('starts on Sonnet medium until a prompt says otherwise', () => {
    expect(name(INITIAL.route)).toBe('sonnet medium')
  })

  test('takes its tier and reason', () => {
    const state = start(INITIAL, 'Design the database schema for orders')
    expect(name(state.route)).toBe('opus high')
    expect(state.reason).toBe('critical task')
  })

  test('returns to Sonnet medium when complex work is done', () => {
    const complex = start(INITIAL, 'Refactor the entire billing module')
    expect(name(start(complex, 'Add a CRUD page for tags').route)).toBe('sonnet medium')
  })

  test('a follow-up, or a turn with no prompt, keeps the route', () => {
    const complex = start(INITIAL, 'Refactor the entire billing module')
    expect(start(complex, 'continue')).toEqual(complex)
    expect(start(complex, '')).toEqual(complex)
  })
})

describe('keeping a warm cache', () => {
  const opus = on('opus', 'high')

  test('a long chat holds the larger model but lowers the effort at once', () => {
    const held = start(opus, 'Add a CRUD page for tags', WARM)
    expect(name(held.route)).toBe('opus medium')
    expect(held.reason).toContain('reusing its cache')
  })

  test('the hold ends after two prompts', () => {
    const first = start(opus, 'Add a CRUD page for tags', WARM)
    const second = start(first, 'Add a CRUD page for teams', WARM)
    const third = start(second, 'Add a CRUD page for roles', WARM)
    expect([first, second, third].map(s => s.route.model)).toEqual(['opus', 'opus', 'sonnet'])
  })

  test('a cold cache or a short chat switches at once', () => {
    expect(start(opus, 'Add a CRUD page', { tokens: 100_000, isWarm: false }).route.model).toBe('sonnet')
    expect(start(opus, 'Add a CRUD page', { tokens: 30_000, isWarm: true }).route.model).toBe('sonnet')
  })

  test('a move up is never held back', () => {
    expect(name(start(on('haiku', 'low'), 'Production is down', WARM).route)).toBe('opus high')
  })

  test('a context too large for Haiku uses Sonnet low', () => {
    expect(name(start(INITIAL, 'What is a closure?', { tokens: 200_000, isWarm: false }).route)).toBe('sonnet low')
  })
})

describe('consecutive simple tasks on a warm cache', () => {
  const COMPLEX = 'Refactor the entire billing module'
  const SIMPLE = ['What is a closure?', 'Rename getUser to fetchUser', 'What is hoisting?']

  /** The route after each prompt, starting from nothing. */
  const routes = (prompts: readonly string[], settings = SETTINGS, from = INITIAL) => {
    let state: RouterState = from
    return prompts.map(prompt => {
      state = startTask(state, prompt, WARM, settings).state
      return name(state.route)
    })
  }

  test('the first keeps the model, the second moves to Haiku low', () => {
    expect(routes([COMPLEX, ...SIMPLE])).toEqual(['opus medium', 'opus low', 'haiku low', 'haiku low'])
  })

  test('the same holds when leaving Sonnet', () => {
    expect(routes(['Debug the queue worker', ...SIMPLE.slice(0, 2)])).toEqual([
      'sonnet high',
      'sonnet low',
      'haiku low',
    ])
  })

  test('a reply like "thanks" neither counts nor resets', () => {
    expect(routes([COMPLEX, 'What is a closure?', 'thanks', 'What is hoisting?'])).toEqual([
      'opus medium',
      'opus low',
      'opus low',
      'haiku low',
    ])
  })

  test('a change of complexity starts the count again', () => {
    const patient = { ...SETTINGS, holdPrompts: 9 }
    expect(
      routes([COMPLEX, SIMPLE[0]!, COMPLEX, SIMPLE[1]!, 'Add a CRUD page', SIMPLE[0]!, SIMPLE[2]!], patient),
    ).toEqual(['opus medium', 'opus low', 'opus medium', 'opus low', 'opus medium', 'opus low', 'haiku low'])
  })

  test('mixed small tasks cannot hold the larger model for ever', () => {
    expect(routes([COMPLEX, SIMPLE[0]!, 'Add a CRUD page', SIMPLE[1]!])).toEqual([
      'opus medium',
      'opus low',
      'opus medium',
      'haiku low',
    ])
  })

  test('hold_prompts 0 still never holds', () => {
    expect(routes([COMPLEX, SIMPLE[0]!], { ...SETTINGS, holdPrompts: 0 })).toEqual(['opus medium', 'haiku low'])
  })

  test('a context too large for Haiku still moves to Sonnet low', () => {
    const huge = { tokens: 200_000, isWarm: true }
    const first = start(start(INITIAL, COMPLEX, huge), SIMPLE[0]!, huge)
    expect([first, start(first, SIMPLE[1]!, huge)].map(s => name(s.route))).toEqual(['opus low', 'sonnet low'])
  })

  test('a pinned route ignores the count', () => {
    const pinned = pin(INITIAL, { model: 'opus', effort: 'high' })
    expect(new Set(routes(SIMPLE, SETTINGS, pinned))).toEqual(new Set(['opus high']))
  })
})

describe('questions about the current work', () => {
  const FOLLOW_UPS = [
    'Why did you choose that approach?',
    'How does it handle refunds?',
    'What does this change do?',
    'Can you explain that again?',
    'What about the edge cases?',
    'Is the new schema backwards compatible?',
    'Will this break the API?',
  ]
  const INDEPENDENT = [
    'What is a closure?',
    'What happens when you type a URL in the browser?',
    'What is SQL injection and how does it work?',
    'What is the difference between let and const?',
    'Format this json',
  ]

  test('keep the model and effort of complex work, however many there are', () => {
    for (const task of ['Refactor the entire billing module', 'Design the database schema', 'Debug the queue worker']) {
      const working = start(INITIAL, task, WARM)
      for (const question of FOLLOW_UPS) expect(start(working, question, WARM), question).toEqual(working)
    }
  })

  test('are not confused with independent simple tasks', () => {
    const working = start(INITIAL, 'Refactor the entire billing module', WARM)
    for (const prompt of INDEPENDENT) expect(name(start(working, prompt, WARM).route), prompt).toBe('opus low')
  })

  test('keep the model that escalation reached', () => {
    const escalated = failTimes(INITIAL, 4).state
    expect(name(start(escalated, 'Why did you change that query?', WARM).route)).toBe('opus medium')
  })

  test('do not keep a larger model for simple work', () => {
    const first = start(start(INITIAL, 'Refactor the entire billing module', WARM), 'What is a closure?', WARM)
    expect(name(start(first, 'How does it work?', WARM).route)).toBe('haiku low')
  })

  test('do not hide a new instruction', () => {
    const working = start(INITIAL, 'Refactor the entire billing module', WARM)
    const next = start(working, 'Does this work? Add a CRUD page for tags', WARM)
    expect(next.reason).toContain('normal development')
  })
})

describe('replies and complaints never lower the route', () => {
  const ORDER = ['haiku low', 'sonnet low', 'sonnet medium', 'sonnet high', 'opus low', 'opus medium', 'opus high']
  const TASKS = [
    'Add a CRUD page for tags',
    'Debug the queue worker',
    'Refactor the entire billing module',
    'Design the database schema for orders',
  ]
  const REPLIES = [
    'go', 'do both', 'not working', 'still no luck', 'yes go ahead with option 2', 'the staging one, not prod',
    'use Redis for that instead', 'keep the retry you added but make the limit configurable',
    'the tenant id is a uuid, not an integer. update your schema',
    'looks good. now do the same for the remaining two modules',
    'which of the files you changed should I review first?',
    'are the two indexes you added really needed?',
    'before we move on, shorten the plan you made',
    'your refactor broke the build', 'nope, the page is blank after that change',
    '1. yes 2. no, leave the old table 3. whichever is easier',
    'make it 10 minutes instead of 60',
  ]
  for (const task of TASKS) {
    test(`after: ${task}`, () => {
      for (const cache of [COLD, WARM]) {
        const working = start(INITIAL, task, cache)
        for (const reply of REPLIES) {
          const after = name(start(working, reply, cache).route)
          expect(ORDER.indexOf(after) >= ORDER.indexOf(name(working.route)), `${reply}: ${after}`).toBe(true)
        }
      }
    })
  }

  test('"continue" after a quick question goes back to the work, "thanks" does not', () => {
    const working = start(INITIAL, 'Refactor the entire billing module')
    const aside = start(working, 'What is a closure?')
    expect(name(aside.route)).toBe('haiku low')
    expect(name(start(aside, 'ok, continue').route)).toBe('opus medium')
    expect(name(start(aside, 'thanks').route)).toBe('haiku low')
  })

  test('a complaint after a quick question is about the work, not the question', () => {
    const aside = start(start(INITIAL, 'Refactor the entire billing module'), 'What is a closure?')
    expect(name(start(aside, 'still not working').route)).toBe('opus high')
  })

  test('a complaint that names a live incident goes straight to the critical route', () => {
    const state = start(start(INITIAL, 'Add a CRUD page for tags'), 'not fixed, and now production is down')
    expect(name(state.route)).toBe('opus high')
  })

  test('a new task still moves down', () => {
    const working = start(INITIAL, 'Design the database schema for orders')
    for (const task of ['Add a CRUD page for tags', 'ok, now write tests for the cart service', 'the date picker shows the wrong month, fix it']) {
      expect(name(start(working, task).route), task).toBe('sonnet medium')
    }
  })

  test('a reply before any task is an ordinary prompt', () => {
    expect(name(start(INITIAL, 'which files did you change?').route)).toBe('haiku low')
  })
})

describe('a simple task goes straight to Haiku when that costs less', () => {
  const MINUTE = 60_000
  const HOUR_CACHE = { tokens: 60_000, isWarm: true, ttl: '1h' as const, leftMs: 58 * MINUTE }
  const opus = start(INITIAL, 'Refactor the entire billing module')
  const sonnet = start(INITIAL, 'Add a CRUD page for tags')
  const ask = (state: RouterState, cache: object) =>
    name(start(state, 'What is a closure?', { ...HOUR_CACHE, ...cache }).route)

  test('from Opus, with most of an hour left on its cache', () => {
    expect(ask(opus, {})).toBe('haiku low')
  })

  test('from Sonnet only while the context is small enough to pay off', () => {
    expect(ask(sonnet, { tokens: 35_000 })).toBe('haiku low')
    expect(ask(sonnet, { tokens: 80_000 })).toBe('sonnet low')
  })

  test('not when the larger cache would lapse before the next task', () => {
    expect(ask(opus, { leftMs: 20 * MINUTE })).toBe('opus low')
    expect(ask(opus, { ttl: '5m', leftMs: 5 * MINUTE })).toBe('opus low')
  })

  test('not above the size where Haiku costs five times as much', () => {
    expect(ask(opus, { tokens: 98_000 })).toBe('opus low')
  })

  test('not for a question about the work', () => {
    expect(name(start(opus, 'why did you choose that approach?', HOUR_CACHE).route)).toBe('opus medium')
  })
})

describe('a prompt that joins a running turn', () => {
  const join = (state: RouterState, text: string) => joinTask(state, text)

  test('may raise the route', () => {
    const working = start(INITIAL, 'Add a CRUD page for tags')
    expect(name(join(working, 'also production is down, look at that first').state.route)).toBe('opus high')
    expect(name(join(working, "that's not working").state.route)).toBe('sonnet high')
  })

  test('never lowers it, because the running task goes on', () => {
    const working = start(INITIAL, 'Design the database schema for orders')
    for (const text of ['What is a closure?', 'and add a CRUD page for tags', 'go', 'Refactor the entire billing module']) {
      expect(join(working, text).state, text).toEqual(working)
    }
  })

  test('does nothing while a route is pinned', () => {
    const pinned = pin(INITIAL, { model: 'haiku', effort: 'low' })
    expect(join(pinned, 'production is down').state).toEqual(pinned)
  })
})

describe('escalation on a verified problem', () => {
  test('the first failure is only a baseline', () => {
    const { state, log } = failTimes(INITIAL, 0)
    expect(name(state.route)).toBe('sonnet medium')
    expect(log).toEqual([])
  })

  test('one failed fix is not enough', () => {
    expect(name(failTimes(INITIAL, 1).state.route)).toBe('sonnet medium')
  })

  test('two failed fixes raise effort, two more reach Opus, and each is logged', () => {
    const { state, log } = failTimes(INITIAL, 4)
    expect(name(state.route)).toBe('opus medium')
    expect(log).toEqual([
      'Sonnet · medium → Sonnet · high: tests still failing after 2 fix attempts',
      'Sonnet · high → Opus · medium: tests still failing after 2 fix attempts',
    ])
    expect(state.escalations).toEqual(log)
  })

  test('stops at Opus high', () => {
    const { state, log } = failTimes(INITIAL, 20)
    expect(name(state.route)).toBe('opus high')
    expect(log).toHaveLength(3)
  })

  test('rerunning a failing check without an edit does not count', () => {
    let state: RouterState = INITIAL
    for (let i = 0; i < 10; i += 1) state = recordCheck(state, 'tests', 'failed', SETTINGS).state
    expect(name(state.route)).toBe('sonnet medium')
  })

  test('writing a failing test first, again and again, does not escalate', () => {
    let state: RouterState = INITIAL
    for (let i = 0; i < 10; i += 1) {
      state = recordCheck(recordEdit(state), 'tests', 'failed', SETTINGS).state
      state = recordCheck(recordEdit(state), 'tests', 'passed', SETTINGS).state
    }
    expect(name(state.route)).toBe('sonnet medium')
  })

  test('blocked checks never escalate', () => {
    let state = recordCheck(INITIAL, 'tests', 'failed', SETTINGS).state
    for (let i = 0; i < 10; i += 1) {
      state = recordCheck(recordEdit(state), 'tests', 'blocked', SETTINGS).state
    }
    expect(name(state.route)).toBe('sonnet medium')
    expect(state.escalations).toEqual([])
  })

  test('lint passing does not clear failing tests', () => {
    let state = failTimes(INITIAL, 1).state
    state = recordCheck(state, 'lint', 'passed', SETTINGS).state
    expect(name(failFix(state).state.route)).toBe('sonnet high')
  })

  test('a new task forgets the old failures', () => {
    const state = start(failTimes(INITIAL, 1).state, 'Add a CRUD page for tags')
    expect(name(failFix(state).state.route)).toBe('sonnet medium')
  })
})

describe('fewer failures is progress', () => {
  /** The escalations after a run of counts, each after an edit, all from one command unless named. */
  const counts = (runs: readonly (number | readonly [number, number])[]) => {
    const log: string[] = []
    let state: RouterState = INITIAL
    for (const run of runs) {
      const [failures, scope] = typeof run === 'number' ? [run, 1] : run
      const step = recordCheck(recordEdit(state), 'tests', 'failed', SETTINGS, failures, `check ${scope}`)
      state = step.state
      if (step.escalation) log.push(step.escalation)
    }
    return log.length
  }

  test('a steady decrease never escalates', () => {
    expect(counts([12, 9, 8, 5, 4, 2, 1])).toBe(0)
  })

  test('the same count, or more, is not progress', () => {
    expect(counts([5, 5, 5])).toBe(1)
    expect(counts([5, 6, 7])).toBe(1)
  })

  test('going up and back to the best so far is not progress', () => {
    expect(counts([5, 8, 5])).toBe(1)
  })

  test('running one file in between does not hide the progress of the whole suite', () => {
    expect(counts([[10, 1], [1, 2], [9, 1], [1, 3], [7, 1]])).toBe(0)
  })

  test('a smaller selection is not progress by itself', () => {
    expect(counts([[10, 1], [1, 2], [1, 2]])).toBe(1)
  })
})

describe('escalation when the user says it is not solved', () => {
  test('moves up one step and logs a fixed reason', () => {
    const step = startTask(INITIAL, "it's still failing", COLD, SETTINGS)
    expect(name(step.state.route)).toBe('sonnet high')
    expect(step.escalation).toBe('Sonnet · medium → Sonnet · high: you reported it is not solved')
    expect(name(start(step.state, 'same error again').route)).toBe('opus medium')
  })

  test('not for a permission or network problem in the prompt', () => {
    for (const text of ['still getting permission denied', 'same error: ECONNREFUSED']) {
      const step = startTask(INITIAL, text, COLD, SETTINGS)
      expect(name(step.state.route), text).toBe('sonnet medium')
      expect(step.escalation).toBeUndefined()
    }
  })

  test('not when the last check was blocked', () => {
    const blocked = recordCheck(INITIAL, 'tests', 'blocked', SETTINGS).state
    expect(name(start(blocked, 'still not working').route)).toBe('sonnet medium')
  })

  test('recovers a task first classified too low', () => {
    const wrong = start(INITIAL, 'What is the fix for this?')
    expect(name(wrong.route)).toBe('haiku low')
    expect(name(start(wrong, 'that did not work').route)).toBe('sonnet medium')
  })
})

describe('manual overrides', () => {
  const pinned = pin(INITIAL, { model: 'opus', effort: 'xhigh' })

  test('a pin survives new tasks, failures and complaints', () => {
    expect(name(start(pinned, 'What is a closure?').route)).toBe('opus xhigh')
    expect(name(start(pin(INITIAL, { model: 'haiku', effort: 'low' }), 'still failing').route)).toBe('haiku low')
    expect(failTimes(pin(INITIAL, { model: 'sonnet', effort: 'low' }), 6).log).toEqual([])
  })

  test('unpinning never leaves xhigh in force', () => {
    const state = start(unpin(pinned), 'continue')
    expect(name(state.route)).toBe('opus high')
    expect(state.isPinned).toBe(false)
  })
})
