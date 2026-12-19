/** What the person reads: the status line and the answer to /route. */

import type { ModelTokens, RouterState } from '../types'
import { LABELS, describe, familyOf } from './policy'

export type Tokens = Record<string, ModelTokens>

export type Usage = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
}

const NONE: ModelTokens = { requests: 0, input: 0, cached: 0, written: 0, output: 0 }

/** The same model with and without its long context suffix is one model. */
export const bare = (id: string): string => id.toLowerCase().replace(/\[1m\]$/, '')

export const addUsage = (tokens: Tokens, model: string, usage: Usage): Tokens => {
  const id = bare(model)
  const { requests, input, cached, written, output } = tokens[id] ?? NONE
  const read = usage.cache_read_input_tokens
  const wrote = usage.cache_creation_input_tokens

  return {
    ...tokens,
    [id]: {
      requests: requests + 1,
      input: input + usage.input_tokens + wrote + read,
      cached: cached + read,
      written: written + wrote,
      output: output + usage.output_tokens,
    },
  }
}

export const statusLine = ({ route, reason }: RouterState): string =>
  `${describe(route)}: ${reason}`

/** The line beneath a response. A skill's own model or a fallback is not the router's choice. */
export const responseLine = (state: RouterState, answeredBy?: string): string => {
  const family = answeredBy === undefined ? state.route.model : familyOf(answeredBy)

  return family === state.route.model
    ? statusLine(state)
    : `${family ? LABELS[family] : answeredBy}: chosen by Claude Code, not ai-router`
}

const count = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ',')

/** `usd` is Claude Code's own estimate, the one /cost shows: it also covers what no hook sees. */
export const report = (state: RouterState, tokens: Tokens, usd?: number): string => {
  const models = Object.entries(tokens).map(
    ([model, { requests, input, cached, written, output }]) =>
      `  ${model}: ${requests} request${requests === 1 ? '' : 's'}, ` +
      `${count(input)} in (${count(cached)} cached), ${count(output)} out, ${count(written)} written to cache`,
  )

  return [
    `${describe(state.route)} (${state.isPinned ? 'manual' : 'automatic'}): ${state.reason}`,
    models.length ? 'Tokens this session, subagents included:' : 'Tokens this session: none yet',
    ...models,
    ...(usd === undefined ? [] : [`Cost, as Claude Code estimates it in /cost: $${usd.toFixed(2)}`]),
    state.escalations.length ? 'Escalations:' : 'Escalations: none',
    ...state.escalations.map(line => `  ${line}`),
  ].join('\n')
}
