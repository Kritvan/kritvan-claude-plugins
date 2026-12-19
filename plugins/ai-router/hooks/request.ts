/** Separates what a person asks from what they pasted along with it. */

export type Request = {
  /** The person's own words, one sentence or thought per line as they wrote it. */
  text: string
  /** Logs, traces, code and data that came with them. */
  material: string
}

const PASTED = /<pasted_content\b[^>]*>([\s\S]*?)<\/pasted_content\b[^>]*>/g
/** Only points at what is below: "do this:", "see the task". The paste is then the request. */
const POINTS =
  /^(?:(?:please|pls|can you|could you|now|ok|hey|hi)[\s,]+)*(?:(?:do|implement|build|follow|handle|execute|complete|start|work on|see|read|check|look at|take care of|continue with|here(?:'s| is| are)?|fix|task|next)\b.{0,30})?[\s:.!-]*$/i

const LONG_LINE = 1_000
/** Lines that a program wrote. One of them alone in a prompt is still read as words. */
const MACHINE: readonly RegExp[] = [
  // timestamps and levels
  /^\W*\d{4}[-/]\d\d[-/]\d\d[T ,]+\d\d:\d\d/,
  /^\W*\d\d:\d\d:\d\d\b/,
  /^(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*,? +\d{1,2} .*\d\d:\d\d/i,
  /^\W*(?:\S+ ?[|:] ?)?\W*(?:error|err|fatal|warn|warning|info|debug|trace|critical|panic|notice|exception|severe|emerg|alert|detail|hint|context|stderr|stdout)\b\s*[\]:|=(]/i,
  // traces
  /^\s*at\s+\S.*[(:/]/,
  /^\s*File ".+", line \d+/,
  /^\s*(?:Traceback|Caused by|Stack ?trace|goroutine \d+|thread '.*' panicked|panic:|#\d+ |\.\.\. \d+ more|\^+\s*$|~+\^*\s*$)/i,
  /^\s*(?:[\w$]+[.\\:])*[A-Z]\w*(?:Error|Exception|Fault|Failure|Panic)\b\s*(?:[:(\[]|$)/,
  /^\s*from \S+:\d+:in\b/,
  // tools
  /^\s*(?:npm|yarn|pnpm) (?:ERR!|WARN|error|notice)/i,
  /^\s*(?:\$|❯|➜|>>>|\w+@[\w-]+[:~].*[$#]) \S/,
  /^\s*(?:FAIL|PASS|FAILED|PASSED|ok|not ok|Segmentation fault|Killed)\b(?:\s+\S*[./:\d]|\s*$)/,
  /^\s*(?:[✓✔✕✖✗×●√⨯❌✅]|\+\+\+ |--- |@@ )/,
  /^\s*(?:Tests?|Test Suites|Test Files|Ran|Duration|Time|Exit code|exit status)\b:?\s+\d/i,
  /SQLSTATE\[|\bHTTP\/\d|^\W*(?:GET|POST|PUT|PATCH|DELETE|HEAD)\s+\/\S*\s+.*\d{3}\b/,
  // data and code
  /^\s*[{}[\]()<>]+[,;]?\s*$/,
  /^\s*["'][^"']+["']\s*:\s*\S/,
  /[;{}]\s*$|=>|\(\)\s*;|\(\)\.\w+\(|<\/\w+>/,
  /^\s*<\/?\w[^>]*>/,
  /(?:^|\s)[\w.-]+=\S+\s+[\w.-]+=\S+/,
  /^\S+(?: \S+)?(?:\s{2,}|\t)\S+(?: \S+)?(?:\s{2,}|\t)\S/,
  /^\s*(?:import|from|const|let|var|def|class|function|return|public|private|package|#include|select|insert into)\b.*(?:[;:({]|=|\bfrom\b.*\bwhere\b)\s*\S*\s*$/i,
]
/** The start of a line tells who wrote it; only a few patterns look at its end. */
const isMachine = (line: string): boolean => {
  const ends = line.length > LONG_LINE ? `${line.slice(0, LONG_LINE / 2)} ${line.slice(-LONG_LINE / 2)}` : line

  return MACHINE.some(pattern => pattern.test(ends))
}
/** A log entry after some words on the same line. */
const INLINE_LOG = /\s\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d.*$/

/** Fenced code and quoted lines are material too. */
const separate = (text: string): Request => {
  let isFenced = false
  const lines = text.split('\n').map(line => {
    const isFence = /^\s*```/.test(line)
    if (isFence) isFenced = !isFenced

    return { line, isMaterial: isFence || isFenced || /^\s*>/.test(line), isBlank: line.trim() === '' }
  })
  const written = lines.filter(one => !one.isBlank)

  if (written.length > 1) {
    for (const one of written) one.isMaterial ||= isMachine(one.line)
    // A line between two that a program wrote belongs to them, unless it asks something.
    for (let i = 1; i < written.length - 1; i += 1) {
      const one = written[i]
      if (one && written[i - 1]?.isMaterial && written[i + 1]?.isMaterial && !/\?\s*$/.test(one.line)) {
        one.isMaterial = true
      }
    }
  }

  return {
    text: lines.filter(one => !one.isMaterial).map(one => one.line.replace(INLINE_LOG, '')).join('\n').trim(),
    material: lines.filter(one => one.isMaterial).map(one => one.line).join('\n'),
  }
}

export const readRequest = (prompt: string): Request => {
  const pasted = [...prompt.matchAll(PASTED)].map(([, inside = '']) => inside).join('\n')
  const own = separate(pasted === '' ? prompt : prompt.replace(PASTED, '\n'))
  if (pasted === '') return own
  if (own.text.length > LONG_LINE || !POINTS.test(own.text)) return { text: own.text, material: `${own.material}\n${pasted}` }

  const inside = separate(pasted)

  return { text: `${own.text}\n${inside.text}`.trim(), material: `${own.material}\n${inside.material}` }
}
