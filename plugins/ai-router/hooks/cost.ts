/** Whether moving a quick task to a smaller model costs less than staying on a warm cache. */

import type { Model } from '../types'

export type Cache = {
  tokens: number
  isWarm: boolean
  /** How long the cache lives after a request, and how much of that is left. */
  ttl?: '5m' | '1h'
  leftMs?: number
}

type Price = { input: number; read: number; output: number }

/**
 * Dollars per million tokens on 2026-12-19, from
 * https://platform.claude.com/docs/en/about-claude/pricing. Only their ratios matter.
 */
const PRICES: Record<Model, Price> = {
  haiku: { input: 0.1, read: 0.01, output: 0.5 },
  sonnet: { input: 2, read: 0.1, output: 10 },
  opus: { input: 4, read: 0.2, output: 20 },
}
/** Above this prompt size Haiku costs five times as much. */
const HAIKU_LONG_PROMPT = 100_000
const HAIKU_LONG_FACTOR = 5
/** What the last answer and the new prompt add to the context that was measured. */
const GROWTH = 5_000
const WRITE_FACTOR = { '5m': 1.25, '1h': 2 }
/** A short answer at low effort. */
const ANSWER = 500
/**
 * The larger model's cache is not refreshed meanwhile. Writing it again costs far more
 * than one quick task saves, so it must live long enough for the work to come back to it.
 */
const ENOUGH_LEFT_MS = 45 * 60_000

export const isCheaperToMove = (from: Model, to: Model, { tokens, isWarm, ttl, leftMs = 0 }: Cache): boolean => {
  if (!isWarm || ttl === undefined || leftMs < ENOUGH_LEFT_MS) return false

  const size = tokens + GROWTH
  const factor = to === 'haiku' && size > HAIKU_LONG_PROMPT ? HAIKU_LONG_FACTOR : 1
  const stay = size * PRICES[from].read + ANSWER * PRICES[from].output
  const move = (size * PRICES[to].input * WRITE_FACTOR[ttl] + ANSWER * PRICES[to].output) * factor

  return move < stay
}
