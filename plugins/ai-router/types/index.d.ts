export type Model = 'haiku' | 'sonnet' | 'opus'
export type Effort = 'low' | 'medium' | 'high' | 'xhigh'
export type Route = { model: Model; effort: Effort }
export type Tier = 'simple' | 'normal' | 'debug' | 'complex' | 'critical'
export type CheckKind = 'tests' | 'build' | 'lint' | 'types'

export type Problem = {
  /** Fixes in a row that did not help. */
  failedFixes: number
  isEdited: boolean
  /** The fewest failures so far, by a fingerprint of what was checked. */
  fewest: Record<string, number>
}

/** Routes, counters and fixed phrases only: never prompt text or tool output. */
export type RouterState = {
  route: Route
  reason: string
  /** How complex the current task is, escalations included. */
  tier: Tier
  /** The last task that was not a quick question, to go back to. Undefined before any. */
  work?: { route: Route; reason: string; tier: Tier }
  /** Set by /route: no classification and no automatic escalation. */
  isPinned: boolean
  /** Prompts in a row that kept a larger model to reuse its cache. */
  held: number
  /** Independent simple tasks in a row. */
  simpleTasks: number
  /** The last check failed because of the environment, not the code. */
  isBlocked: boolean
  /** Checks that fail now, with the fixes that did not help. */
  problems: Partial<Record<CheckKind, Problem>>
  escalations: string[]
}

export type ModelTokens = {
  requests: number
  input: number
  cached: number
  /** Written to the cache, part of `input`: these cost more than plain input. */
  written: number
  output: number
}

declare module 'claude-code' {
  interface PluginState {
    'ai-router': {
      router: Shaped<RouterState>
      tokens: Shaped<Record<string, ModelTokens>>
    }
  }
}
