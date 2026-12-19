#!/usr/bin/env node
// Measures how ai-router routes labelled prompts. Needs Node 22.18 or later; makes no model calls.
//
//   node scripts/evaluate.mjs                 every set in tests/prompts
//   node scripts/evaluate.mjs --misses a.json the prompts it got wrong in a set of your own
//
// The rules were written with the dev*, sealed-test and round1-* sets in view, so a high
// score there proves little. final-* was scored once, after the rules were frozen for
// 0.1.3. Once you tune on it, write a new set before you quote a number again.

import { readFileSync, readdirSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { basename, join } from 'node:path'

// The plugin imports its files without an extension, as Claude Code loads them.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context)
    } catch (error) {
      if (specifier.startsWith('.')) return next(`${specifier}.ts`, context)
      throw error
    }
  },
})

const plugin = new URL('../plugins/ai-router/', import.meta.url)
const { INITIAL, startTask } = await import(new URL('hooks/router.ts', plugin))
const { TIERS } = await import(new URL('hooks/policy.ts', plugin))

const SETTINGS = { failedFixes: 2, switchTokens: 30_000, holdPrompts: 2 }
const COLD = { tokens: 0, isWarm: false }
const LADDER = ['haiku low', 'sonnet low', 'sonnet medium', 'sonnet high', 'opus low', 'opus medium', 'opus high']
/** Work that a reply or a complaint then follows. */
const WORK = ['Debug the queue worker', 'Refactor the entire billing module', 'Design the database schema for orders']

const send = (state, prompt) => startTask(state, prompt, COLD, SETTINGS).state
const step = ({ route }) => LADDER.indexOf(`${route.model} ${route.effort}`)

const evaluate = file => {
  const totals = new Map()
  const misses = []
  const add = (name, isRight) => {
    const [right, all] = totals.get(name) ?? [0, 0]
    totals.set(name, [right + (isRight ? 1 : 0), all + 1])
  }

  for (const { prompt, category } of JSON.parse(readFileSync(file, 'utf8'))) {
    if (category === 'followup' || category === 'complaint') {
      for (const task of WORK) {
        const before = send(INITIAL, task)
        const isKept = step(send(before, prompt)) >= step(before)
        add(`${category}: not lowered`, isKept)
        if (!isKept && task === WORK.at(-1)) misses.push([category, 'lowered', prompt])
      }
    } else {
      const { tier } = send(INITIAL, prompt)
      const isRight = tier === category
      add('all tasks', isRight)
      add(`task: ${category}`, isRight)
      if (tier === 'critical') add('called critical, and is', isRight)
      if (!isRight) misses.push([category, tier, prompt])
    }
  }

  return { totals, misses }
}

const args = process.argv.slice(2)
const isShowing = args.includes('--misses')
const named = args.filter(arg => arg !== '--misses')
const folder = new URL('tests/prompts/', plugin).pathname
const files = named.length > 0 ? named : readdirSync(folder).sort().map(name => join(folder, name))

for (const file of files) {
  const { totals, misses } = evaluate(file)
  console.log(`\n${basename(file)}`)
  for (const [name, [right, all]] of [...totals].sort()) {
    console.log(`  ${name.padEnd(26)} ${`${right}/${all}`.padStart(8)}  ${((100 * right) / all).toFixed(1).padStart(5)}%`)
  }
  if (isShowing) for (const [want, got, prompt] of misses) console.log(`  ${want} -> ${got}: ${prompt.slice(0, 160)}`)
}
