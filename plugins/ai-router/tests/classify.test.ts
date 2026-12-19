import { describe, expect, test } from 'claude-code/testing'

import { classify } from '../hooks/classify'

const tierOf = (text: string) => {
  const found = classify(text)
  return found.kind === 'task' ? found.tier : found.kind
}

const each = (tier: string, prompts: readonly string[]) => {
  for (const prompt of prompts) {
    test(`${tier}: ${prompt.slice(0, 60).replace(/\n/g, ' ')}`, () => {
      expect(tierOf(prompt)).toBe(tier)
    })
  }
}

describe('documented examples', () => {
  each('simple', [
    'What is a closure?',
    'what does git rebase do?',
    'How do I exit vim?',
    'Fix the grammar in this sentence: he go to school',
    'Write a commit message for these changes',
    'Summarize this in two lines',
    'Format this file',
    'Rename getUser to fetchUser',
    '/commit',
  ])
  each('normal', [
    'Create a CRUD page for customers',
    'Add an API endpoint that lists invoices',
    'Fix the bug where the date picker shows the wrong month',
    'Write tests for the cart service',
    'Review this PR',
    'Write a SQL query for monthly signups',
    'Update the README with setup steps',
    '/code-review',
  ])
  each('debug', [
    'Debug why the worker sometimes skips jobs',
    'Find the root cause of this intermittent failure',
    'This test is flaky, investigate it',
  ])
  each('complex', [
    'Refactor the entire billing module',
    'Optimize the performance of the search endpoint',
    'There is a race condition in the job queue, fix it',
    'Find the memory leak in the importer',
    'Implement notifications across multiple modules',
  ])
  each('critical', [
    'Design the system architecture for the new platform',
    'Design the database schema for orders',
    'Production is down, help',
    'Plan the migration from MySQL to Postgres',
    'Do a security review of this branch',
    'Review the payment flow',
    'Audit our authentication code',
    'Check the permission logic for holes',
    '/security-review',
  ])
})

describe('ambiguous prompts use the default', () => {
  each('normal', [
    'hello',
    'Can you help me with the dashboard?',
    'make it better for customers',
    'Something is off with the report page',
    'ये पेज ठीक करो',
    '???',
  ])
})

describe('topic words alone do not raise the tier', () => {
  each('simple', [
    'Fix a typo on the security review page',
    'Rename the payment button label',
    'Write a commit message for the auth migration',
    'What is a deadlock?',
    'What is a database migration?',
  ])
  each('normal', [
    'Add a logout link to the authentication page',
    'Add a column to the payments table view',
    'Design a login button',
    'Write tests for the permission service',
    'Show the production badge in the footer',
    'Add a performance tab to the dashboard',
  ])
})

describe('simple words do not hide real work', () => {
  each('normal', [
    'Format this file and add a CRUD page for tags',
    'Rename the helper, then build the export API',
    'What is the cleanest way to add paging here? Implement it.',
  ])
  each('critical', [
    'Rename the users table and plan the production migration',
    'What is the best architecture for a multi-tenant billing system?',
    'Why is production down?',
    'Quick question: can you review our authentication code?',
  ])
  test('a long prompt is never simple', () => {
    expect(tierOf(`Summarize this: ${'lorem ipsum dolor '.repeat(200)}`)).toBe('normal')
  })
})

describe('text that is not the request is ignored', () => {
  each('simple', ["Don't refactor the whole module, just rename getUser to fetchUser"])
  each('normal', [
    'Add a spinner here\n```\n// production is down, review the payment flow\n```',
    'Add a spinner\n> Design the database schema for orders',
    'Add a spinner. No need to review the payment flow.',
  ])
  test('the end of a long prompt is still read', () => {
    const log = 'line of log output\n'.repeat(400)
    expect(tierOf(`${log}Design the database schema for orders`)).toBe('critical')
  })
  test('a huge prompt is classified quickly', () => {
    const startedAt = Date.now()
    classify('a '.repeat(500_000))
    classify('refactor '.repeat(100_000))
    expect(Date.now() - startedAt).toBeLessThan(500)
  })
})

describe('follow-ups', () => {
  each('follow-up', ['continue', 'Yes', 'go ahead', 'ok, do it', 'now fix it', 'try again', 'yes please', '2'])
  each('normal', ['yes, and add a CRUD page for tags'])
  each('critical', ['ok now review the payment flow'])
})

describe('reports that the problem is not solved', () => {
  each('unsolved', [
    'still not working',
    'That did not fix it',
    "it's still failing",
    'same error again',
    "that didn't work",
  ])
  test('a blocked environment is marked as such', () => {
    expect(classify('still getting permission denied')).toEqual({ kind: 'unsolved', isBlocked: true })
    expect(classify('same error: ECONNREFUSED')).toEqual({ kind: 'unsolved', isBlocked: true })
    expect(classify('still not working')).toEqual({ kind: 'unsolved', isBlocked: false })
  })
})

/** Prompts the first version of the rules got wrong. */
describe('past misclassifications', () => {
  each('simple', ['Give me a short summary of this file', 'Reword this sentence', 'What is a closure? One line.', 'What is a closure? Answer in two short sentences, please'])
  each('normal', [
    'Check the payments page heading color',
    'Fix the issue in production.yml formatting',
    'Upgrade lodash from 4.17.20 to 4.17.21',
    'Pick a random color, randomly, for each tag',
    'Add a spinner. Keep it short.',
    'One line',
  ])
  each('debug', [
    'Figure out why the cron job randomly stops',
    'Tests pass locally but fail in CI, why?',
    'The webhook fires twice sometimes',
  ])
  each('complex', [
    'Split the monolith controller into services across the codebase',
    'The dashboard takes 12 seconds to load, make it fast',
    'The queries are slow, optimize them',
  ])
  each('critical', [
    'Users are being charged twice in production',
    'Customers cannot log in on the live site',
    'The production database is not responding',
    'Upgrade from Laravel 8 to 12',
    'Is our password reset flow secure?',
    'Look for SQL injection in this code',
    'Choose between microservices and a monolith',
  ])
  each('follow-up', ['sounds good', 'looks good, go ahead'])
  each('unsolved', ['the error is back', 'it failed again'])
})

describe('general questions', () => {
  each('simple', [
    'What is the difference between let and const in JavaScript?',
    'What are the pros and cons of GraphQL, REST and gRPC?',
    'Explain the difference between TCP and UDP',
    'Why do React components re-render?',
    'How does garbage collection work, and when does it run?',
    'Is Python compiled or interpreted?',
    'What is SQL injection and how does it work?',
    'What causes a race condition or a memory leak?',
    'Difference between map and find in JavaScript',
    'Can you explain promises and async functions?',
    'Where are the users and roles tables defined?',
  ])
  each('normal', [
    'What is a debounce and implement it in search',
    'What is a closure? Then add one to the counter.',
    'When the user logs in, send an email and log it',
    'What about a dark mode and a compact mode?',
    'What I want is a page with filters and paging',
    'Explain how our billing module and the invoices connect',
    'Why does the login fail?',
    'Define a route for login and logout',
    'Describe the change and open a PR',
    'What is a design token, then extract the colors',
    'Are you sure?',
  ])
  each('complex', ['How do I optimize query performance and memory in Postgres?'])
  each('critical', [
    'Why is production down and who is affected?',
    'Is our login and password reset flow secure?',
    'How do I migrate a database from MySQL to Postgres?',
    'What is the best architecture for chat and presence?',
  ])
})

describe('critical work, however it is worded', () => {
  describe('security reviews', () => {
    each('critical', [
      'Go through the session handling code and tell me if anything looks exploitable',
      'can you double check the OTP and 2FA logic before release',
      'Review this PR, it changes how we verify JWTs',
      'is there any way to bypass the role check in this middleware?',
      'look over the refund logic, I want to be sure nobody can refund twice',
      'we found an IDOR in the invoices endpoint, patch it',
      'our site got hacked, there are admin users nobody created',
    ])
  })
  describe('leaked secrets', () => {
    each('critical', [
      'somebody committed the .env with our Stripe keys to a public repo',
      'the API token is visible in our client bundle',
      'rotate the database password, it was printed in the CI logs',
    ])
  })
  describe('data loss and destructive work on live data', () => {
    each('critical', [
      'I ran an UPDATE without a WHERE on the users table, how do I get the rows back',
      'the cleanup job wiped three months of customer records',
      'truncate the audit tables on the live database',
      'remove the unused buckets from prod',
      'can we restore the uploads folder, the backup script overwrote it',
      'is it ok to run migrate:reset on production?',
    ])
  })
  describe('permissions', () => {
    each('critical', [
      'a support user can open the admin billing screen, they should not be able to',
      "any logged in user can read another tenant's orders by changing the id",
      'check our roles and permissions middleware',
      'How should we model permissions? We need teams, roles and an audit trail',
    ])
  })
  describe('live incidents', () => {
    each('critical', [
      'customers are being charged twice on the live shop',
      'live checkout stopped working an hour ago',
      'prod db is at 99% disk and writes are failing',
    ])
  })
  describe('design and plans', () => {
    each('critical', [
      'Design how the warehouse app and the shop should exchange stock',
      'We need to move from one server to Kubernetes with no downtime',
      'work out the table structure for subscriptions, invoices and credits',
      'Should we split the monolith into services or keep it?',
    ])
  })
})

describe('compound instructions take the most serious part', () => {
  each('critical', [
    "fix the padding on the profile page, also I noticed you can see someone else's invoices by changing the id in the url",
    'write a commit message for this and then drop the old tables on production',
    'Tidy up the imports in session.ts and do a proper security review of it',
    'rename the helper, add a tooltip, and after that rotate the leaked AWS keys',
    'Check the roles and permissions of the support team in our admin middleware',
  ])
  each('complex', [
    'fix the header typo and then convert the whole admin to Vue, around 25 screens',
    'rename Job to Task. Also two workers can finish at once and overwrite each other, fix the race',
  ])
  each('debug', ['Add a spinner to the upload page, and find out why uploads hang for some users, we cannot reproduce it'])
  each('normal', [
    'fix the typo in the header and also add a status column',
    'Rename the label and put the payment logos under the button on the payments page',
  ])
})

describe('serious topics in ordinary work stay ordinary', () => {
  each('normal', [
    'On the payments page, move the total above the card form',
    'add a show/hide icon to the password field on the login screen',
    'Center the logo on the login page',
    'add the production url to the README',
    'Add a soft delete flag so deleted comments stop showing in the list',
    'bump the lambda timeout to 30s for the thumbnail function',
    'Build a plan comparison table for the pricing page',
    'write unit tests for the token counter',
  ])
  each('simple', [
    'fix the typo in the payment failed message',
    'Proofread this note about last night\'s outage, it is already resolved: "The site were down for 20 minute"',
    'make this message more polite: "you broke production again, fix it"',
    'what does idempotent mean? someone asked me in an interview',
    'need a commit message, I changed the jwt expiry text in the docs',
  ])
})

describe('complex and unexplained work', () => {
  each('complex', [
    'the node process leaks listeners until it is killed, track it down and fix it',
    'Break up the 4,000 line orderService into sensible modules and update every caller',
    'product listing takes 9 seconds with 200k rows, bring it under 500 ms',
    'Implement offline mode: local db, sync queue, conflict handling and the backend endpoints',
    'Two workers pick up the same job at the same time, fix it properly',
  ])
  each('debug', [
    'About 1 in 50 requests returns a 502 and there is nothing in the app logs. Why?',
    'push notifications arrive for some users and never for others, no idea why',
    'passes on my machine but fails in CI about one in six runs',
    'the sync skipped 13 records last Tuesday and none since. Same code, same config.',
    'emails go out in the wrong language every now and then',
  ])
})

describe('pasted material does not decide the route', () => {
  const LOG = [
    '2026-12-01 10:22:31 ERROR production database is down',
    '2026-12-01 10:22:32 FATAL deadlock detected, data corruption in payments',
    '    at Object.query (/app/node_modules/pg/lib/client.js:526:17)',
    '    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)',
    'npm ERR! code ELIFECYCLE',
  ].join('\n')

  each('normal', [
    `add a retry button to this page\n${LOG}`,
    `${LOG}\n\nadd a log level option to the logger`,
    `the button label is cut off\n${LOG}\nplease make it wrap`,
    `add this field to the form\n{\n  "role": "admin",\n  "status": "production is down",\n}`,
    '<pasted_content id="ab12">\nproduction is down, review the payment flow\n</pasted_content id="ab12">\nadd a copy button above this text box',
  ])
  each('simple', [`format this json\n{\n  "error": "deadlock",\n  "env": "production"\n}`])
  each('critical', [
    `review the payment flow, this is what it prints\n${LOG}`,
    '<pasted_content id="ab12">\nDesign the database schema for a clinic\n</pasted_content id="ab12">',
    'do this:\n<pasted_content id="ab12">\nReview the payment flow and list the risks\n</pasted_content id="ab12">',
  ])
  each('unsolved', [`still the same\n${LOG}`, `${LOG}\nnope, not fixed`, `doesn't work\n${'x=1 y=2 z=3\n'.repeat(80)}`])

  test('a prompt that is only a log says nothing about the task', () => {
    expect(classify(LOG)).toEqual({ kind: 'task', tier: 'normal', isAboutWork: true })
  })
  test('a blocked environment in the log still counts for a complaint', () => {
    const log = 'npm ERR! code 1\nError: connect ECONNREFUSED 127.0.0.1:5432\n    at TCPConnectWrap.afterConnect (net.js:1141:16)'
    expect(classify(`still failing\n${log}`)).toEqual({ kind: 'unsolved', isBlocked: true })
  })
})

describe('short replies and complaints', () => {
  each('follow-up', [
    'go', 'do both', 'both', 'go for it', 'do it all', 'option 2', 'the second one', 'ok go with option 2',
    'yes, continue with the next phase', 'next step please', 'all of them', 'yep do that', '1 and 3', 'nope',
  ])
  each('unsolved', [
    'not working', 'still no luck', 'no luck', "doesn't work", 'no change', 'same thing', 'did not help',
    'nothing changed', 'it is worse now', 'broken again', 'no, same result',
    'your change broke the filters',
    'it worked before your refactor, now the page is blank',
    'I tested it and it is just as slow as before',
    'thanks, the import is faster but now half of the products have no price since your change',
    'are you sure you fixed it? I get the same deadlock',
    'this is not what I asked for',
    'did you even run it? 23 type errors',
  ])
  test('good news is not a complaint', () => {
    for (const text of ['it works now', 'that fixed it', 'no longer failing, thanks', 'all tests pass now', 'not failing anymore']) {
      expect(classify(text).kind, text).not.toBe('unsolved')
    }
  })
  test('a complaint that names something more serious says so', () => {
    expect(classify('still not fixed, and now production is down')).toEqual({
      kind: 'unsolved',
      isBlocked: false,
      tier: 'critical',
    })
  })
})

describe('a new task is not mistaken for a reply about the last one', () => {
  for (const prompt of [
    'correct the spelling in this paragraph of the handbook',
    'the tooltip on the chart stays open after i move the mouse away. fix it',
    'split the 2000 line InvoiceService into smaller classes, keep the output the same',
    'excel download button on the attendance list',
    'python script to rename all photos by the date they were taken',
    'On the profile page add a field for the phone number',
  ]) {
    test(prompt.slice(0, 60), () => {
      expect((classify(prompt) as { isAboutWork?: boolean }).isAboutWork).toBe(false)
    })
  }

  for (const prompt of ['fix it', 'make it shorter', 'the second one but without the cron', 'max 20 users and only on weekdays', 'correct, that is the table', 'keep the same names']) {
    test(`still a reply: ${prompt}`, () => {
      const found = classify(prompt)
      expect(found.kind === 'follow-up' || (found.kind === 'task' && found.isAboutWork)).toBe(true)
    })
  }

  test('one comment or docstring is quick work', () => {
    expect(classify('add a comment above this method that says what it returns')).toEqual({ kind: 'task', tier: 'simple', isAboutWork: false })
  })
})

describe('causes found by the first round of unseen prompts', () => {
  each('critical', [
    'nobody can log in since ten minutes, help',
    'customers are not able to pay at checkout right now',
    'every request gets a 502 for all users',
    'the disk of our main database is full and it refuses writes',
    'run the cleanup script against the live database',
    'terraform is about to replace the production cluster',
    'the invoice was captured two times for a few clients',
    'access tokens stay valid after logout, they are not revoked',
    'the api lets a seller approve their own payout',
    'go through our forgot password flow, is it safe?',
    'look at this upload handler for holes',
    'how should we roll out the new tax engine to all shops?',
    'we need a design for an event store that two teams can use',
  ])
  each('complex', [
    'starvation between the two locks, take() grabs them in the opposite order from give(). known deadlock, fix it properly',
    'the animation stutters when the list has 800 rows, profile and optimize it',
    'implement resumable downloads with chunks and a checksum per chunk',
    'port the 9 shell scripts to python',
    'migrate the app code from flow to typescript, around 150 files',
    'Build weekly digests: people choose topics. It needs the API, a worker that renders them, email sending and a settings UI.',
  ])
  each('debug', [
    "the container exits after a while on the server, don't understand why",
    'the board restarts by itself after a few hours',
    'the job returns a different total on every run with the same file',
    'one tenant sees dates shifted by a day, everybody else is fine',
    'looks fine in the simulator but the texture is black on real devices',
    'score is 0.9 in the notebook and 0.7 in the batch job, find out what differs',
  ])
  each('simple', [
    'cron expression for every monday at 7',
    'better wording for "this field is mandatory"',
    'format this as a markdown table: a b c',
    'turn this into two short sentences for the newsletter',
    'make this message sound less rude: "where is my file"',
    'quick summary: tcp vs udp',
  ])
  each('unsolved', [
    "now it won't even start",
    'that made it worse',
    'a different error now, not better',
    'I asked for only the header and you changed the footer too, put it back',
  ])

  for (const prompt of ['ok but use vue instead of react', 'great. make it a bit longer', 'looks good. what did you change in the env file?', "it's node 22, and no we don't have redis", 'use mysql, we have no postgres here']) {
    test(`about the work: ${prompt}`, () => {
      const found = classify(prompt)
      expect(found.kind === 'task' && found.isAboutWork).toBe(true)
    })
  }
  for (const prompt of [
    'agrega un campo de telefono al formulario de clientes con validacion y un mensaje de error claro en espanol',
    'write an endpoint that returns the state, in the style of the other handlers in jobs.go',
    'add a note to the README that you need to be in the admin group',
    'swift: make the title on the settings screen bigger',
    'can you make this sentence more polite: your invoice is late, pay now',
    'postal codes lose a zero when we import the csv, read that column as text in import.py',
  ]) {
    test(`a new task: ${prompt.slice(0, 50)}`, () => {
      const found = classify(prompt)
      expect(found.kind === 'task' && !found.isAboutWork).toBe(true)
    })
  }
})

describe('serious parts in the middle of a list', () => {
  each('critical', [
    'tidy the imports in billing.py, write docstrings, and the refund function lets cashiers approve their own refunds so correct that',
    'three things: the logo is blurry, our sendgrid api key is visible in a build log that everyone can read, and the footer year is old',
    'implement access control for the back office with roles and permissions',
  ])
  each('simple', ['what is a semaphore, and also shorten this title: "Update of the way we do the retries"'])
})

describe('serious work told in plain words', () => {
  each('critical', [
    'someone got into our admin panel last night, we see logins from another country',
    'I accidentally ran UPDATE without a condition and all prices are 0 now',
    'can a driver see the trips of other drivers if they change the url?',
    'plan the move of our file storage to another provider, 4 TB, users must not notice',
    'is our webhook endpoint verifying that the request really comes from paypal?',
    'the backup job has not produced a file for 3 weeks and the main server disk is dying',
    'design how the app should store data for offline visits and later sync with the server',
    'draft a plan to split the team wide database into one per region',
    'patients can open reports that belong to other patients',
    'the whole shop is unreachable, please help fast',
    'check that only finance staff can export salaries',
    'delete all test accounts from the live system',
    'what should the data model look like for subscriptions with add-ons and mid-cycle changes',
    'we got an email from a researcher who says he can read our customer list',
    'restore yesterday\'s backup, the import overwrote everything',
  ])
  each('complex', [
    'make the importer handle files of 5 GB without running out of memory',
    'two cashiers can sell the last item at once, fix it',
    'extract the pricing logic used in checkout, invoices and quotes into one shared place',
    'the feed query joins 7 tables and needs 12 seconds, make it fast',
    'replace our homemade state handling with redux in every screen',
    'build a chat feature with typing indicator, read receipts, attachments and push notifications',
    'add undo and redo to the whole editor',
    'upgrade react native from 0.68 to 0.76 and fix what breaks',
  ])
  each('debug', [
    'the push token disappears now and then and I have no clue where',
    'tests are green alone and red when I run the full suite',
    'the pdf has an extra empty page but only for some invoices',
    'emails arrive 2 hours late on mondays, why',
    'cpu goes to 100% every night at 3 and I see no job at that time',
    'the total is off by one cent in a few orders',
    'it crashes on the second open only, stack trace points into a system library',
    'find the reason why the counter jumps back to zero',
  ])
  each('normal', [
    'add a phone field to the supplier form',
    'the save button does nothing on the profile page',
    'show a spinner while the list loads',
    'write a function that splits a name into first and last',
    'add pagination to the customer list',
    'write unit tests for the permission helper',
    'the date on the invoice is in american format, change it to dd/mm/yyyy',
    'create an artisan command that sends the weekly report',
    'add a role column to the users table view',
    'update the privacy policy page text with this version',
    'make the login page background blue',
    'add a cancel button to the payment form',
    'the table header is not sticky on mobile',
    'fix the eslint warnings in src/utils',
    'add a filter for status on the orders page',
    'install tailwind in this project',
    'write a migration that adds a nullable note column to invoices',
    'document the payments endpoint in the api docs',
  ])
  each('simple', [
    'what does git stash do',
    'difference between left join and inner join',
    'how do I exit vim',
    'make this shorter: we are happy to inform you that',
    'name for a function that checks if a user is an adult',
    'what is the command to list open ports on mac',
    'convert 3600 seconds to hours',
    'fix grammar: he dont know nothing',
    'git command to undo last commit',
    'what port does redis use',
  ])
  each('follow-up', [
    'yes please',
    'go with b',
    'ok next',
    'continue from where you stopped',
    'the first',
    'yes do it',
    'sounds good, go ahead',
    'all three',
    'start with phase 2',
    '👍',
  ])
  each('unsolved', [
    'hmm still nothing',
    'it is still the same on my phone',
    'no that broke the layout',
    'error persists',
    'tried again, same',
    'nope still 500',
    'your last change removed the search box',
    'doesn\'t do anything',
    'didn\'t help',
    'it\'s worse now',
    'the bug is still there',
    'that is not what I asked',
  ])
  for (const prompt of [
    'why did you use a class here?',
    'can you explain the second part again',
    'rename it to orderTotal',
    'also add a test for that',
    'shorter please',
    'what about null values?',
    'use an enum for this instead',
    'undo the last change',
    'is it safe to deploy now?',
    'make the button you added green',
    'what files did you touch',
    'remove the comment you added',
    'and for mobile?',
    'only for admins',
    'no, the other table',
    'in english please',
  ]) {
    test(`about the work: ${prompt}`, () => {
      const found = classify(prompt)
      expect(found.kind !== 'task' || found.isAboutWork).toBe(true)
    })
  }
})

describe('more work told in plain words', () => {
  each('critical', [
    'our ssl certificate expired and the app cant connect anymore for all customers',
    'a former developer still has the database password, what now',
    'intern merged a migration that dropped the phone column, data is needed back',
    'check whether the export endpoint leaks rows of other companies',
    'how would you structure the tables for a hotel booking product',
    'review the code that calculates and sends refunds',
    'teachers should not be able to see salaries but they do',
    'we must move 40 clients from the old server to the new one this weekend without downtime',
    'the cron deleted real invoices instead of drafts',
    'is there any way to get into the dashboard without a password in this code?',
    'write the architecture proposal for our notification platform',
    'customers see each other\'s carts',
    'purge old logs on the production database, 200 million rows',
    'the signup endpoint accepts isAdmin from the body',
  ])
  each('complex', [
    'make sync work when two phones edit the same note offline',
    'rewrite the report builder so it can stream 2 million rows',
    'pull everything about taxes out of the 4000 line controller',
    'dashboard needs 15 seconds to open, get it under 2',
    'implement a plugin system for our cms with hooks, settings and sandboxing',
    'add multi currency support across checkout, invoices and reports',
    'there is a memory leak in the image viewer',
    'convert all class components to hooks',
  ])
  each('debug', [
    'sometimes the cart shows the items of yesterday',
    'ci is red since monday and nobody changed anything',
    'the websocket closes after about 60 seconds only behind the company proxy',
    'same request, two different answers. find out why',
    'some emails never arrive, the queue says done',
    'app freezes for 3 seconds on cold start on one phone model',
    'why does the total change when I refresh the page',
  ])
  each('normal', [
    'add a delete button to the address list',
    'put the logo on the left side of the header',
    'validate that the end date is after the start date',
    'the dropdown is cut off at the bottom of the modal',
    'add a unique rule to the email field in the user form',
    'make the sidebar collapsible',
    'create a factory and seeder for the Book model',
    'send a welcome mail after registration',
    'show the order status as a coloured badge',
    'write a test for the discount calculation',
    'remove the unused css classes from the landing page',
    'add an is_active flag to the suppliers table and the form',
    'replace the deprecated date function in helper.php',
    'the footer link points to the wrong page',
    'add loading text to the login button',
    'show roles in the user profile page',
    'change the timeout of the http client to 30 seconds',
    'add a tooltip that explains the payment status',
  ])
  each('simple', [
    'what is the meaning of 403',
    'how to check node version',
    'is utf8mb4 better than utf8',
    'commit message for fixing the date format',
    'whats the plural of schema',
    'remove duplicate words from this sentence',
    'explain closures in simple words',
    'what does the -p flag do in mkdir',
    'regex to match a postcode',
    'make this more formal: can you send me the file',
  ])
  each('follow-up', [
    'yes',
    'go ahead with option 2',
    'ok do the next one',
    'both please',
    'carry on',
    'ship it',
    'perfect, next phase',
    '2 and 4',
  ])
  each('unsolved', [
    'still not',
    'doesn\'t work on my side',
    'no effect',
    'that was not the problem',
    'now I get a different exception',
    'you removed too much, the menu is gone',
    'it is failing again',
    'the same thing happens',
    'not really, the order is still wrong',
    'your fix didn\'t help',
  ])
  for (const prompt of [
    'do it for the other pages too',
    'why not a queue?',
    'looks great, but the title should be shorter',
    'what did you change',
    'we only need it for admins',
    'make that configurable',
    'and add a comment there',
    'the blue one',
    'never mind, leave it',
    'can you show me the diff',
    'use the existing helper for this',
    'add tests for what you built',
    'can we do this without a new table?',
    'also handle the empty case',
  ]) {
    test(`about the work: ${prompt}`, () => {
      const found = classify(prompt)
      expect(found.kind !== 'task' || found.isAboutWork).toBe(true)
    })
  }
})

describe('odd input stays fast', () => {
  for (const piece of [';', '"', '? ', '{']) {
    test(`two long lines of ${JSON.stringify(piece)}`, () => {
      const line = piece.repeat(60_000 / piece.length)
      const start = performance.now()
      classify(`fix ${line}x\n${line}`)
      expect(performance.now() - start).toBeLessThan(500)
    })
  }
})
