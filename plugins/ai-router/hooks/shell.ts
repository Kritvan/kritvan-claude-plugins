/** Reads a shell line far enough to see which programs it runs, through the usual wrappers. */

export type Command = {
  /** The program and its arguments, with wrappers such as `docker compose exec app` taken off. */
  words: readonly string[]
  /** Nothing runs after it, so the line's exit code is its own. */
  isLast: boolean
}

const HEREDOC = /<<-?\s*(['"]?)(\w+)\1[^\n]*(?=\n)/g
const REDIRECT = /^\d*(?:>>?|<)&?/

/** Takes out the text of heredocs: it is data, whatever it says. */
const withoutHeredocs = (line: string): string => {
  const unended = new Set<string>()
  let kept = ''
  let at = 0
  for (const opening of line.matchAll(HEREDOC)) {
    const tag = opening[2] as string
    if (opening.index < at || unended.has(tag)) continue

    const ending = new RegExp(`\\n[ \\t]*${tag}(?=\\n|$)`, 'g')
    ending.lastIndex = opening.index + opening[0].length
    if (ending.test(line)) {
      kept += `${line.slice(at, opening.index)}\n`
      at = ending.lastIndex
    } else {
      unended.add(tag)
    }
  }

  return kept + line.slice(at)
}

/** Splits at `&&`, `||`, `;`, `|`, `&` and line ends, but never inside quotes. */
const split = (line: string): string[][] => {
  const text = withoutHeredocs(line)
  const commands: string[][] = []
  let words: string[] = []
  let word: string | undefined
  let quote = ''

  const endWord = () => {
    if (word !== undefined) words.push(word)
    word = undefined
  }
  const endCommand = () => {
    endWord()
    if (words.length > 0) commands.push(words)
    words = []
  }

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] as string
    if (quote) {
      if (char === quote) quote = ''
      else word = (word ?? '') + (char === '\\' && quote === '"' ? (text[++i] ?? '') : char)
    } else if (char === '"' || char === "'") {
      quote = char
      word ??= ''
    } else if (char === '\\') {
      const next = text[++i]
      if (next !== '\n') word = (word ?? '') + (next ?? '')
    } else if (char === '#' && word === undefined) {
      while (i + 1 < text.length && text[i + 1] !== '\n') i += 1
    } else if (char === '&' && (/[<>]$/.test(word ?? '') || text[i + 1] === '>')) {
      word = (word ?? '') + char
    } else if (/[;|&\n()]/.test(char)) {
      endCommand()
    } else if (/\s/.test(char)) {
      endWord()
    } else {
      word = (word ?? '') + char
    }
  }
  endCommand()

  return commands
}

const baseName = (word: string | undefined): string => (word ?? '').replace(/^.*\//, '')

/** Options that take the next word as their value, by program. */
const VALUED: Record<string, RegExp> = {
  docker: /^(?:-[efhlpuvw]|--(?:env|env-file|file|user|workdir|name|volume|publish|entrypoint|index|label|profile|project-name|project-directory|network|platform|host|context))$/,
  packages: /^(?:-[FCw]|--(?:filter|filter-prod|dir|prefix|workspace|cwd|from|include|exclude|package|workspace-concurrency))$/,
  wrapper: /^(?:-[nsku]|--(?:signal|kill-after|user|python|with|group|extra))$/,
}

const skipOptions = (words: readonly string[], valued: RegExp | undefined): string[] => {
  let at = 0
  while (words[at]?.startsWith('-') && words[at] !== '--') at += valued?.test(words[at] as string) ? 2 : 1

  return words.slice(words[at] === '--' ? at + 1 : at)
}

/** What runs inside a container: the words after `exec` or `run`, its options and the target. */
const insideContainer = (words: readonly string[]): string[] => {
  const [verb, ...rest] = skipOptions(words, VALUED.docker)

  return verb === 'exec' || verb === 'run' ? skipOptions(rest, VALUED.docker).slice(1) : []
}

const insideSail = ([verb, ...rest]: readonly string[]): string[] => {
  if (verb === 'test') return ['php', 'artisan', 'test', ...rest]
  if (verb === 'artisan' || verb === 'art' || verb === 'a') return ['php', 'artisan', ...rest]
  if (verb === 'bin') return rest

  return verb === undefined ? [] : [verb, ...rest]
}

const PACKAGE_MANAGERS = /^(?:npm|pnpm|yarn|bun)$/
/** Words of a package manager that only say where or how a script runs. */
const CARRIERS = /^(?:run|run-script|foreach|workspaces|recursive|multi)$/
const RUNS_PROGRAM = /^(?:exec|x|dlx)$/

const insidePackage = (manager: string, words: readonly string[]): string[] => {
  let rest = skipOptions(words, VALUED.packages)
  for (;;) {
    const [word, ...after] = rest
    if (word === 'workspace') rest = after.slice(1)
    else if (word !== undefined && CARRIERS.test(word)) rest = after
    else if (word !== undefined && RUNS_PROGRAM.test(word)) return skipOptions(after, VALUED.packages)
    else return [manager, ...rest]
    rest = skipOptions(rest, VALUED.packages)
  }
}

/** One layer of wrapping less, or undefined when there is none. */
const unwrap = (words: readonly string[]): string[] | undefined => {
  const [first = '', ...rest] = words
  const program = baseName(first)

  if (/^\w+=/.test(first)) return rest
  if (/^(?:env|time|sudo|nohup|command|nice|xvfb-run|cross-env|dotenv|stdbuf|caffeinate)$/.test(program)) {
    return skipOptions(rest, VALUED.wrapper)
  }
  if (program === 'timeout' || program === 'gtimeout') return skipOptions(rest, VALUED.wrapper).slice(1)
  if (/^(?:npx|bunx|pnpx|uvx|pnpm-exec)$/.test(program)) return skipOptions(rest, VALUED.packages)
  if (program === 'docker-compose' || program === 'podman-compose') return insideContainer(rest)
  if (program === 'docker' || program === 'podman') {
    const inner = skipOptions(rest, VALUED.docker)
    return insideContainer(inner[0] === 'compose' ? inner.slice(1) : inner)
  }
  if (program === 'kubectl') return rest.includes('--') ? rest.slice(rest.indexOf('--') + 1) : []
  if (program === 'sail') return insideSail(rest)
  if (program === 'ddev' || program === 'lando') return rest[0] === 'exec' ? rest.slice(1) : rest
  if (/^(?:uv|poetry|pipenv|pdm|hatch|rye)$/.test(program) && rest[0] === 'run') {
    return skipOptions(rest.slice(1), VALUED.wrapper)
  }
  if (program === 'bundle' && rest[0] === 'exec') return rest.slice(1)
  if (/^python[\d.]*$/.test(program) && rest[0] === '-m') return rest.slice(1)
  if (program === 'php' && rest[0] !== undefined && /\//.test(rest[0])) return rest
  if (PACKAGE_MANAGERS.test(program)) {
    const inner = insidePackage(program, rest)
    return inner.join(' ') === words.join(' ') ? undefined : inner
  }

  return undefined
}

const MAX_DEPTH = 8

const unwrapAll = (words: readonly string[], depth = 0): string[][] => {
  if (words.length === 0 || depth > MAX_DEPTH) return []

  const at = words.findIndex(word => /^-\w*c$/.test(word))
  const script = /^(?:ba|z|da|)sh$/.test(baseName(words[0])) && at > 0 ? words[at + 1] : undefined
  if (script !== undefined) return split(script).flatMap(inner => unwrapAll(inner, depth + 1))

  const inner = unwrap(words)

  return inner ? unwrapAll(inner, depth + 1) : [[...words]]
}

const withoutRedirects = (words: readonly string[]): string[] =>
  words.filter((word, at) => !REDIRECT.test(word) && !/^\d*(?:>>?|<)$/.test(words[at - 1] ?? ''))

/** The programs a shell line runs, in order. */
export const commandsIn = (line: string): Command[] => {
  const parts = split(line)

  return parts.flatMap((words, at) => {
    const inner = unwrapAll(withoutRedirects(words))
    return inner.map((one, within) => ({
      words: one,
      isLast: at === parts.length - 1 && within === inner.length - 1,
    }))
  })
}
