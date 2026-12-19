import { describe, expect, test } from 'claude-code/testing'

import { checkKind, failureCount, judge, readCheck } from '../hooks/outcome'

describe('which commands are checks', () => {
  test('common test, build, lint and type commands', () => {
    const cases: Record<string, string> = {
      'npm test': 'tests',
      'npm run test:unit -- cart': 'tests',
      'cd app && pnpm vitest run': 'tests',
      'npx jest src/a.test.ts 2>&1 | tail -20': 'tests',
      'python -m pytest -q': 'tests',
      'php artisan test': 'tests',
      './vendor/bin/phpunit': 'tests',
      'go test ./...': 'tests',
      'cargo test': 'tests',
      'npm run build': 'build',
      'cargo build --release': 'build',
      'npx tsc --noEmit': 'types',
      'npm run lint': 'lint',
      'npx eslint .': 'lint',
    }
    for (const [command, kind] of Object.entries(cases)) {
      expect(checkKind(command), command).toBe(kind)
    }
  })

  test('other commands are not checks', () => {
    for (const command of ['ls', 'git push', 'npm install', 'curl https://x.test', 'cat jest.config.js', 'git commit -m "npm test"', 'test -f a.txt']) {
      expect(checkKind(command), command).toBeUndefined()
    }
  })
})

describe('what an outcome means', () => {
  test('a real failure', () => {
    expect(judge({ isError: true, text: 'Exit code 1\n1 failed, 2 passed' })).toBe('failed')
  })

  test('a failure whose exit code a pipe hid', () => {
    expect(judge({ text: 'Tests: 2 failed, 10 passed' })).toBe('failed')
    expect(judge({ text: 'Tests: 0 failed, 10 passed' })).toBe('passed')
    expect(judge({ text: 'Found 3 errors in 2 files.' })).toBe('failed')
    expect(judge({ text: 'Found 0 errors.' })).toBe('passed')
  })

  test('permission failures are blocked', () => {
    expect(judge({ deny: 'no' })).toBe('blocked')
    for (const text of [
      'touch in /x needs approval.',
      'Permission to use Bash with command npm test has been denied.',
      'sh: ./run: Permission denied',
      'Error: EACCES: permission denied, open x',
    ]) {
      expect(judge({ isError: true, text }), text).toBe('blocked')
    }
  })

  test('network failures are blocked', () => {
    for (const text of [
      'connect ECONNREFUSED 127.0.0.1:5432',
      'getaddrinfo ENOTFOUND registry.npmjs.org',
      'curl: (6) Could not resolve host: x.test',
      'SQLSTATE[HY000] [2002] Connection refused',
      '503 Service Unavailable',
    ]) {
      expect(judge({ isError: true, text }), text).toBe('blocked')
    }
  })

  test('infrastructure failures are blocked', () => {
    for (const text of [
      'Exit code 127\nzsh: command not found: pnpm',
      'ENOSPC: no space left on device',
      'Cannot connect to the Docker daemon at unix:///var/run/docker.sock',
      'JavaScript heap out of memory',
      'Error: listen EADDRINUSE: address already in use :::3000',
      'Command timed out after 2m',
      '[Request interrupted by user for tool use]',
    ]) {
      expect(judge({ isError: true, text }), text).toBe('blocked')
    }
  })

  test('a failed test caused by a dead database is blocked', () => {
    expect(judge({ isError: true, text: '4 failed\nconnect ECONNREFUSED 127.0.0.1:3306' })).toBe('blocked')
  })
})

describe('checks behind wrappers and workspaces', () => {
  const each = (kind: string | undefined, commands: readonly string[]) =>
    test(`${kind ?? 'not a check'}: ${commands[0]}`, () => {
      for (const command of commands) expect(checkKind(command), command).toBe(kind)
    })

  // Laravel Sail
  each('tests', [
    './vendor/bin/sail test',
    'sail test --filter=CartTest',
    'sail artisan test --parallel',
    'vendor/bin/sail pest',
    'sail php vendor/bin/phpunit tests/Unit',
    'sail npm run test:unit',
  ])
  each('lint', ['sail pint --test', './vendor/bin/pint --test'])
  each('build', ['sail npm run build'])
  // Docker and Docker Compose
  each('tests', [
    'docker compose exec -T app php artisan test',
    'docker-compose run --rm -e APP_ENV=testing app vendor/bin/phpunit',
    'docker compose -f docker-compose.test.yml --profile ci run --rm api pytest -q',
    'docker compose exec --user www-data --workdir /app web npm test',
    'docker exec -it web pnpm vitest run',
    'docker compose exec app sh -c "cd /srv && npm test"',
  ])
  each('types', ['docker compose run --rm web npx tsc --noEmit'])
  // Workspaces
  each('tests', [
    'pnpm --filter web test',
    'pnpm -F @acme/api run test:unit',
    'pnpm --filter=./apps/* test',
    'pnpm -r --parallel test',
    'pnpm -C packages/ui test',
    'pnpm --filter web exec vitest run',
    'yarn workspace web test',
    'yarn workspaces foreach -A run test',
    'npm test -w web',
    'npm -w web run test',
    'npm --prefix app test',
    'npx turbo run test --filter=web',
    'nx run-many -t test',
    'nx test web',
  ])
  each('lint', ['pnpm -r run lint', 'pnpm --filter web lint'])
  each('build', ['pnpm --filter "@acme/*" build'])
  // Ordinary wrappers and other runners
  each('tests', [
    'timeout 300 npm test',
    'time CI=1 npx vitest run',
    'bash -lc "go test ./..."',
    'uv run pytest',
    'bundle exec rspec spec/models',
    'mvn -q test',
    './gradlew :app:testDebugUnitTest',
    'python manage.py test shop',
    'node --test',
    'flutter test',
  ])
  each(undefined, [
    'docker compose up -d',
    'docker compose logs tests',
    'docker ps',
    'sail up -d',
    'pnpm --filter test install',
    'pnpm add -D vitest',
    'npx jest --version',
    'echo "run npm test; npm run lint"',
    'git commit -m "fix: api; npm test passes"',
    'grep -rn "npm test" docs',
    "cat > notes.md <<'EOF'\nnpm test\nEOF",
    '# npm test',
  ])

  test('a check that says nothing about its own command is known by its exit code alone', () => {
    expect(readCheck('npm test')).toMatchObject({ kind: 'tests', isLast: true })
    expect(readCheck('cd app; npm test')).toMatchObject({ kind: 'tests', isLast: true })
    expect(readCheck('npm test -- -t "a | b; c"')).toMatchObject({ isLast: true })
    expect(readCheck('npm test 2>&1 | tail -20')).toMatchObject({ isLast: false })
    expect(readCheck('npm test && git push')).toMatchObject({ isLast: false })
  })

  test('the same check has the same scope however its output is cut, another has its own', () => {
    const scope = (command: string) => readCheck(command)?.scope
    expect(scope('npm test 2>&1 | tail -20')).toBe(scope('npm  test | head'))
    expect(scope('npm test')).not.toBe(scope('npm test -- cart'))
  })
})

describe('passing tests are never a failure', () => {
  const PASSED: Record<string, string> = {
    'a title that counts failures': '  3 failed logins lock the account\n    ✓ locks it\n  10 passing (2s)',
    'a title that reads like a summary': 'found 2 errors in the form\nTests:       10 passed, 10 total',
    'a log line printed by a test': 'ERROR 1 failed job was retried\nTests  10 passed (10)',
    'a word about failing': '2 failing requests are retried\nOK (10 tests, 20 assertions)',
    'an explicit zero': 'test result: ok. 10 passed; 0 failed; 0 ignored; finished in 0.01s',
    'a colored summary': '\u001b[1mTests:\u001b[22m \u001b[32m10 passed\u001b[39m, 10 total',
    'phpunit zeros': 'Tests run: 12, Failures: 0, Errors: 0, Skipped: 1',
  }
  for (const [name, text] of Object.entries(PASSED)) {
    test(name, () => {
      expect(judge({ text }, false)).toBe('passed')
    })
  }

  test('when what follows them in the command fails', () => {
    for (const text of [
      'Tests:       10 passed, 10 total\nerror: failed to push some refs',
      '===== 10 passed in 0.12s =====\ndeploy.sh: line 3: exit 1',
      'ok  \tacme/cart\t0.012s\nfatal: not a git repository',
    ]) {
      expect(judge({ isError: true, text }, false), text).toBe('passed')
    }
  })

  test('when only a coverage threshold is missed', () => {
    const text = 'Tests:       10 passed, 10 total\nJest: "global" coverage threshold for lines (80%) not met: 71%'
    expect(judge({ isError: true, text }, true)).toBe('passed')
  })

  test('an exit code of 0 that is the check\'s own is the last word', () => {
    expect(judge({ text: '2 failed' }, true)).toBe('passed')
  })
})

describe('how many failures a run reports', () => {
  const COUNTS: Record<string, [string, number | undefined]> = {
    jest: ['Test Suites: 1 failed, 4 passed, 5 total\nTests:       3 failed, 20 passed, 23 total', 3],
    'jest, a suite that cannot start': ['Test Suites: 1 failed, 1 total\nTests:       0 total', 1],
    vitest: [' Test Files  1 failed | 2 passed (3)\n      Tests  4 failed | 10 passed (14)', 4],
    pytest: ['FAILED tests/test_a.py::test_x - assert 2 == 3\n===== 2 failed, 10 passed, 1 warning in 0.12s =====', 2],
    phpunit: ['FAILURES!\nTests: 10, Assertions: 20, Errors: 1, Failures: 2.', 3],
    pest: ['  Tests:    2 failed, 10 passed (30 assertions)\n  Duration: 0.50s', 2],
    mocha: ['  10 passing (2s)\n  3 failing', 3],
    rspec: ['10 examples, 2 failures, 1 pending', 2],
    go: ['--- FAIL: TestA (0.00s)\n--- FAIL: TestB (0.00s)\nFAIL\tacme/cart\t0.01s', 2],
    cargo: ['test result: FAILED. 10 passed; 2 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s', 2],
    bun: [' 10 pass\n 2 fail\nRan 12 tests across 3 files. [0.10s]', 2],
    node: ['# tests 12\n# pass 10\n# fail 2', 2],
    unittest: ['Ran 10 tests in 0.010s\n\nFAILED (failures=2, errors=1)', 3],
    maven: ['[ERROR] Tests run: 10, Failures: 2, Errors: 1, Skipped: 0', 3],
    gradle: ['10 tests completed, 2 failed', 2],
    eslint: ['✖ 5 problems (3 errors, 2 warnings)', 3],
    tsc: ['Found 3 errors in 2 files.', 3],
    'plain tsc': ['a.ts(1,2): error TS2322: no\nb.ts(3,4): error TS2345: no', 2],
    'two workspaces': ['packages/a test: Tests  1 failed | 4 passed (5)\npackages/b test: Tests  2 failed | 3 passed (5)', 3],
    'nothing countable': ['Segmentation fault', undefined],
  }
  for (const [name, [text, count]] of Object.entries(COUNTS)) {
    test(name, () => {
      expect(failureCount(text)).toBe(count)
      expect(judge({ isError: true, text }, true)).toBe('failed')
    })
  }

  test('a stopped container or a missing script is the environment', () => {
    for (const text of [
      'Sail is not running.',
      'service "app" is not running',
      'Error response from daemon: container 3f2a is not running',
      'npm error Missing script: "test"',
    ]) {
      expect(judge({ isError: true, text }, true), text).toBe('blocked')
    }
  })
})

describe('heredocs', () => {
  test('a check after one is found, whatever the text in it says', () => {
    expect(readCheck("cat > a.txt <<'EOF'\nnpm run build\nEOF\nnpx vitest run")?.kind).toBe('tests')
    expect(readCheck('cat > a.txt <<EOF\nnpm test\nEOF')).toBeUndefined()
  })

  test('many that never end stay fast', () => {
    const start = performance.now()
    readCheck('cat <<EOF\n'.repeat(6_000))
    expect(performance.now() - start).toBeLessThan(500)
  })
})
