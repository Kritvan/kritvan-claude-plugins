import { describe, expect, test } from 'claude-code/testing'

import {
  TIERS,
  clampEffort,
  clampModel,
  familyOf,
  modelFor,
  nextRung,
  parseOverride,
} from '../hooks/policy'

describe('tiers', () => {
  test('match the documented table', () => {
    expect(TIERS.simple.route).toEqual({ model: 'haiku', effort: 'low' })
    expect(TIERS.normal.route).toEqual({ model: 'sonnet', effort: 'medium' })
    expect(TIERS.debug.route).toEqual({ model: 'sonnet', effort: 'high' })
    expect(TIERS.complex.route).toEqual({ model: 'opus', effort: 'medium' })
    expect(TIERS.critical.route).toEqual({ model: 'opus', effort: 'high' })
  })
})

describe('restrictions', () => {
  test('only Haiku, Sonnet and Opus have a family', () => {
    expect(familyOf('claude-opus-5-5[1m]')).toBe('opus')
    expect(familyOf('us.anthropic.claude-sonnet-5-5-v1:0')).toBe('sonnet')
    expect(familyOf('Haiku')).toBe('haiku')
    expect(familyOf('claude-fable-5-2')).toBeUndefined()
    expect(familyOf('gpt-x')).toBeUndefined()
    expect(familyOf('gateway/fable-opus-proxy')).toBeUndefined()
    expect(familyOf('octopus-large')).toBeUndefined()
  })

  test('Fable becomes Opus, other unknown models Sonnet', () => {
    expect(clampModel('claude-fable-5-2')).toBe('opus')
    expect(clampModel('claude-fable-5-2[1m]')).toBe('opus[1m]')
    expect(clampModel('mystery')).toBe('sonnet')
    expect(clampModel('claude-haiku-5-5')).toBe('claude-haiku-5-5')
  })

  test('automatic effort never exceeds high', () => {
    expect(clampEffort('max')).toBe('high')
    expect(clampEffort('xhigh')).toBe('high')
    expect(clampEffort('low')).toBe('low')
    expect(clampEffort(900)).toBe('medium')
    expect(clampEffort(undefined)).toBeUndefined()
  })
})

describe('model ids', () => {
  test('the session id is kept when the family already matches', () => {
    expect(modelFor('opus', 'claude-opus-5-1')).toBe('claude-opus-5-1')
  })

  test('the long context suffix follows to Sonnet and Opus only', () => {
    expect(modelFor('opus', 'claude-sonnet-5-5[1m]')).toBe('opus[1m]')
    expect(modelFor('haiku', 'claude-sonnet-5-5[1m]')).toBe('haiku')
    expect(modelFor('sonnet', 'claude-opus-5-5')).toBe('sonnet')
  })
})

describe('escalation ladder', () => {
  test('raises effort before the model and stops at Opus high', () => {
    const seen: string[] = []
    let route: ReturnType<typeof nextRung> = { model: 'haiku', effort: 'low' }
    while (route) {
      seen.push(`${route.model} ${route.effort}`)
      route = nextRung(route)
    }
    expect(seen).toEqual([
      'haiku low',
      'sonnet medium',
      'sonnet high',
      'opus medium',
      'opus high',
    ])
  })
})

describe('/route arguments', () => {
  test('status, auto and pins', () => {
    expect(parseOverride('')).toEqual({ kind: 'status' })
    expect(parseOverride('status')).toEqual({ kind: 'status' })
    expect(parseOverride(' AUTO ')).toEqual({ kind: 'auto' })
    expect(parseOverride('opus high')).toEqual({
      kind: 'pin',
      route: { model: 'opus', effort: 'high' },
    })
  })

  test('a model alone takes its usual effort', () => {
    expect(parseOverride('haiku')).toEqual({
      kind: 'pin',
      route: { model: 'haiku', effort: 'low' },
    })
    expect(parseOverride('opus')).toEqual({
      kind: 'pin',
      route: { model: 'opus', effort: 'medium' },
    })
  })

  test('the model and effort limits apply to manual overrides', () => {
    for (const args of ['fable', 'fable high', 'claude-fable-5-2', 'opus max', 'gpt high']) {
      expect(parseOverride(args).kind, args).toBe('error')
    }
  })

  test('xhigh needs a reason and is not offered on Haiku', () => {
    expect(parseOverride('opus xhigh').kind).toBe('error')
    expect(parseOverride('haiku xhigh because').kind).toBe('error')
    expect(parseOverride('opus xhigh ledger rewrite')).toEqual({
      kind: 'pin',
      route: { model: 'opus', effort: 'xhigh' },
    })
  })

  test('an unknown effort is an error, not a guess', () => {
    expect(parseOverride('opus hihg').kind).toBe('error')
  })
})
