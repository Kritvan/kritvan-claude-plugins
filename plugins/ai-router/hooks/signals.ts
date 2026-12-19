/** The words that tell how serious a piece of work is. Each entry is a kind of work, not an example. */

import type { Tier } from './policy'

/** Matches `a` and then `b`, at most `gap` characters apart. */
const after = (a: string, b: string, gap = 60): RegExp =>
  new RegExp(String.raw`\b(?:${a})\b.{0,${gap}}\b(?:${b})\b`)
/** The same in either order. */
const near = (a: string, b: string, gap = 60): RegExp =>
  new RegExp(`${after(a, b, gap).source}|${after(b, a, gap).source}`)

const LIVE = String.raw`(?:production|prod|live (?:site|server|shop|store|db|database|system|app|environment|env|api|website|checkout|customers?|users?|data|cluster|instance|traffic|tables?|machine)|(?:on|in|to|from|the) live(?! (?:updates?|preview|chat|reload|orders?|stream\w*|search|view|demo|editing|scores?|feed)))(?!\.\w)`

// ── Critical ────────────────────────────────────────────────────────────────

const INCIDENT = String.raw`down|outage|incident|crash\w*|broken|fail\w*|stopped|stops|not (?:responding|working|loading)|unresponsive|(?<!no )(?:issues?|errors?|bugs?)|emergency|5\d\ds?|tim(?:ing|es|ed) out|stuck|full|9\d ?%|100 ?%|cannot|can't|lost|losing|gone|empty|hacked|hung|frozen|(?<!not )urgent\w*`

const EVERYONE = String.raw`(?:everyone|everybody|nobody|no one|all (?:of )?(?:our |the )?(?:users|customers|clients|requests|orders)|every (?:user|customer|request|order|client)|(?:customers|users|clients|people|merchants|patients|guests|drivers))`
/** What people come for. When nobody can do it, the system is down whatever it is called. */
const ESSENTIAL = String.raw`log ?in|sign ?in|pay|check ?out|order|place (?:\w+ )?orders?|buy|book|access|connect|open (?:the )?(?:app|site|website)|use (?:the )?(?:app|site|website|system)`

const DATA = String.raw`data|rows?|records?|tables?|databases?|db|schemas?|backups?|buckets?|partitions?|volumes?|clusters?|uploads?|files?|orders|customers|users|sessions|logs|collections?|indexes|queues?|migrat\w+|namespaces?|servers?|instances?|accounts?|entries|invoices|payments|products|everything`
const DESTROY = String.raw`drop|dropping|truncat\w+|purg\w+|wip(?:e|ing)|eras(?:e|ing)|destroy\w*|terminat(?:e|ing)|migrate[: ]+(?:reset|fresh|refresh)|db[: ]+(?:drop|wipe|reset)|rm -rf`
const REMOVE = String.raw`delet(?:e|ing)|remov(?:e|ing)|reset|flush|clean(?:ing)? ?up|clear|overwrite`
const WAS_LOST = String.raw`wiped|overwr(?:ote|itten)|erased|nuked|(?:is|are|got|was|were|been|have|has|had|i|we|it|job|script|cron|migration|import|sync|command|deploy|seeder|someone|somebody|accidentally) (?:\w+ )?(?:deleted|lost|gone|removed|corrupted|dropped|truncated)`

const SECRET = String.raw`secrets?|(?:api|access|secret|private|ssh|signing|aws|stripe|encryption|service account|live)(?: \w+)? (?:keys?|tokens?)|credentials?|creds|passwords?|tokens?|env file|keys|certificates?`
const EXPOSED = String.raw`leaked|exposed|compromised|stolen|pushed|committed|printed|(?:in|into) (?:the |our |a )?(?:\w+ ){0,3}(?:bundle|repo\w*|git history)|public (?:\w+ )?(?:repo\w*|bundle|bucket|gist)|(?:ex|former|previous|old)[- ]?(?:employee|developer|dev|admin|contractor|colleague|staff|agency)|in (?:\S+ ){0,4}logs?|visible|(?:can|could) (?:read|see|access)`

const WEAKNESS = String.raw`vulnerab\w+|exploit\w*|(?<!dependency )injections?|xss|csrf|ssrf|idor|rce|remote code execution|path traversal|privilege escalation|brute.?force\w*|spoof\w*|insecure|secure|security (?:holes?|issues?|flaws?|bugs?|problems?|risks?|patch\w*|fix\w*|incidents?)|owasp|cve-\d+\S*|(?:for|any|has) holes`

const REVIEW = String.raw`review|re-?check|audit|check(?! why)|verify|assess|inspect|evaluate|examine|go (?:through|over)|look (?:at|over|into|through)|double.?check|sanity.?check|(?:make|be|am|is|are) (?:not )?(?:sure|safe|correct)`
const SENSITIVE = String.raw`payments?|payouts?|refunds?|billing|auth|authn|authz|authenticat\w+|authori[sz]ation|oauth\d?|sso|saml|jwts?|(?:refresh|access|session|csrf) tokens?|session (?:handling|management|security|code|logic)|(?:reset|forgot\w*|change|recover\w*) (?:my |your |the )?password|redirect uris?|state param\w*|password (?:reset|recovery|flow|hash\w*|storage|policy|change|check\w*)|2fa|mfa|otp|two.factor|permissions?|roles?|access (?:control|rules?|rights?|checks?)|acls?|rbac|row.level security|rls|signatures?|signing|encrypt\w*|crypto\w*|impersonat\w*|tenant isolation|(?:login|checkout|sign-?(?:up|in)|registration) (?:flow|logic|code|api|endpoint|handler|middleware|attempts?)`
/** A review of how something looks, not of what it does. */
const LOOKS = String.raw`(?!.*\b(?:colou?rs?|headings?|labels?|icons?|copy|layout|spacing|fonts?|text|wording|buttons?|styl\w+|css|padding|margins?|align\w*|typos?|spelling|responsive|placeholders?|logos?|translations?)\b)`

const PERSON = String.raw`users?(?: \w)?|customers?|anyone|anybody|someone|somebody|guests?|editors?|support(?: \w+)?|viewers?|members?|tenants?|employees?|staff|agents?|visitors?|clients?|drivers?|patients?|students?|teachers?|doctors?|sellers?|buyers?|vendors?|merchants?|partners?|managers?|cashiers?|contractors?|owners?|employers?|you|they`
const OTHERS = String.raw`(?:another|other|any|someone else's|anyone's|anybody's|different|each other's)(?: \w+){0,2}`
const REACH = String.raw`see|view|open|access|read|edit|download|reach|change|delete|fetch|approve|get into`

const BUILT = String.raw`system|platform|schema|database|data ?(?:model|base|warehouse)|tables|micro-?services?|infrastructure|architecture|backend|setup|integration|topology|protocol|event (?:bus|flow)|pipeline`
const PLACES = String.raw`aws|gcp|azure|kubernetes|k8s|eks|ecs|gke|aurora|postgres\w*|mysql|mariadb|mongo\w*|dynamo\w*|the cloud|cloud|new (?:server|data ?cent(?:er|re)|hosting|region|database|provider)`
const NOT_A_PROJECT_PLAN = String.raw`(?! (?:page|table|comparison|cards?|field|column|names?|picker|selector|type|model|section|view|limits?|tiers?|id|badge))`

export const CRITICAL: readonly RegExp[] = [
  // Live incidents
  near(LIVE, INCIDENT, 90),
  new RegExp(String.raw`\b(?:users|customers)\b.*\b(?:in|on) (?:the )?(?:production|prod|live (?:site|server))\b(?!\.\w)`),
  new RegExp(String.raw`\b${EVERYONE}\b.{0,20}\b(?:can'?t|cannot|can ?not|can (?=.*\bnobody)|(?:are|is) (?:not able|unable) to|unable to|can)\b(?<=n'?t|not|to|(?:nobody|no one)\b.{0,20}can) (?:${ESSENTIAL})\b`),
  new RegExp(String.raw`\b(?:[45]\d\d|down|errors?|fail\w*|reject\w*|tim\w+ out)\b.{0,30}\bfor (?:everyone|everybody|all (?:the |our )?(?:users|customers|clients))\b`),
  /\b(?:primary|main|master) (?:\w+ )?(?:db|database|server|cluster)\b.{0,60}\b(?:full|down|read.?only|refus\w*|unreachable|crash\w*)\b|\bpager (?:went|is going|goes|just)\b|\bstop the bleeding\b/,
  /\b(?:site|website|shop|store|platform|system|server|app|api|everything|database|db|checkout) (?:is|are|went|goes|was) (?:completely |totally |all )?(?:down|unreachable|unavailable|dead|not (?:reachable|responding|accessible))\b/,
  // Data loss, and destructive work on live data
  near(`${DESTROY}|(?:${REMOVE})(?=.{0,60}\\b(?:${DATA})\\b)`, LIVE, 90),
  after(REMOVE, `(?:${DATA}) .{0,30}(?:${LIVE})`, 60),
  after(LIVE, `(?:${REMOVE})`, 60),
  after('run|execute|apply|fire|launch', `(?:against|on|in|over) (?:the |our )?(?:${LIVE})`, 60),
  near('replac(?:e|es|ing)|recreat(?:e|es|ing)', `(?:${LIVE}) (?:\\w+ )?(?:instance|cluster|database|db|rds|server|volume|bucket)`, 60),
  new RegExp(String.raw`\b(?:accidentally|by (?:mistake|accident)|mistakenly|oops)\b(?=.*\b(?:ran|run|delet\w*|updat\w*|dropp?\w*|overw\w+|remov\w*|reset|execut\w*|wip\w+|truncat\w*)\b)(?=.*\b(?:${DATA}|all|update|prices|production|prod|live)\b)`),
  /\bdropped (?:the |a |our )?(?:\S+ ){0,3}(?:column|table|database|index)s?\b|\b(?:data|rows|records) (?:is |are )?(?:needed|wanted) back\b/,
  // Backups that cannot be relied on
  /\bbackups?\b(?! (?:button|page|icon|screen|codes?|email)).{0,50}\b(?:not|fail\w*|stopped|missing|never|empty|corrupt\w*|hasn't|haven't|didn't|isn't|aren't)\b|\bno (?:recent |working |valid )?backups?\b/,
  /\b(?:server|db|database|raid|main|primary) (?:\w+ )?disks? (?:is|are) (?:dying|failing|dead|full|broken)\b/,
  /\bwithout (?:an? |the |any )?where\b|\bforgot (?:the|a) where\b/,
  near(WAS_LOST, `(?:customers?|users?|clients?|real|our|the|all|some|years? of|months? of)(?: \\w+){0,2} (?:${DATA})|${DATA}`, 50),
  after('recover|restore|undelete|bring back', String.raw`data|rows?|records?|databases?|db|backups?|tables?|files|uploads?|customers|orders|sessions`, 40),
  /\bget (?:\S+ ){0,4}(?:rows?|data|records?|files?|orders?|tables?|customers) back\b|\bdata (?:loss|corruption)\b/,
  // Leaked secrets and break-ins
  near(`${SECRET}|\\.env`, EXPOSED, 80),
  new RegExp(String.raw`(?:^|\s)\.env\b.{0,60}\b(?:${EXPOSED})\b|\b(?:${EXPOSED})\b.{0,60}\s\.env\b`),
  /\b(?:certificate|cert|ssl|tls|domain) (?:has |have |is |just )?(?:expired|revoked)\b/,
  after('rotat(?:e|ing)|revok(?:e|ing)', SECRET, 60),
  /\b(?:hacked|hackers?|breach(?:ed)?|malware|ransomware|intruders?|intrusion|backdoor|defaced)\b/,
  /\b(?:someone|somebody|they|attackers?|stranger|who) (?:\w+ )?(?:got|gets|broke|breaks|getting|logged|entered) in(?:to|side)?\b(?!.* (?:a|the) (?:error|loop|state))/,
  /\blogins? (?:\w+ )?from (?:another|other|an? unknown|an? foreign|strange|different) (?:country|countries|places?|locations?|ips?|cit(?:y|ies))\b/,
  /\b(?:researcher|reporter|stranger|outsider|competitor|hacker|anyone|anybody|the public|google)\b.{0,60}\b(?:can|could|was able to|is able to) (?:\w+ )?(?:read|see|access|download|open|list|get)\b/,
  /\b(?:unknown|unrecogni[sz]ed|strange|suspicious|rogue) (?:\w+ )?(?:admins?|users?|accounts?|cron\w*|process\w*|ips?|logins?|ssh keys?|traffic)\b/,
  // Security, payment, authentication and permission logic
  /\bsecurity (?:review|audit|assessment|check|scan|test)\b|\bthreat model\w*\b|\bvulnerabilit(?:y|ies)\b|\bpen-? ?test\w*\b/,
  after(String.raw`look for|find|found|check|scan|is|are|review|audit|test|fix|patch|prevent|protect|close|against|anything|looks?|says?|report\w*`, WEAKNESS, 80),
  after('implement|build|introduce|create|rework', 'rbac|(?:role.based )?access control|permissions? (?:system|model|layer|checks?)|roles and permissions', 60),
  after(WEAKNESS, 'fix|patch|found|close|urgent|report\\w*', 80),
  new RegExp(String.raw`\b(?:${REVIEW})\b${LOOKS}.{0,100}\b(?:${SENSITIVE})\b`),
  // A protection that does not protect
  near(SENSITIVE, String.raw`(?:not|never|\w+n'?t) (?:\w+ )?(?:revoked|invalidated|expired?|expiring|checked|validated|verified|enforced|rotated|hashed|encrypted|signed)`, 60),
  after('lets?|allows?|letting|allowing', `(?:${PERSON}|(?:an? |the |any )?\\w+) (?:\\w+ ){0,2}(?:approve|bypass|skip|(?:${REACH}) (?:${OTHERS}))`, 20),
  near(String.raw`bypass\w*|circumvent|get around`, String.raw`auth\w*|checks?|login|permissions?|roles?|middleware|it|security|2fa|otp|limits?|paywall`, 60),
  /\b(?:by|just|if (?:you|i|they|he|someone|somebody|users?)|when (?:you|i|they)) (?:just |simply |only )?(?:chang|edit|guess|increment|swap)(?:es?|ing) (?:the |an? )?(?:\w+ ){0,2}(?:ids?|uuid|number|url|link)\b/,
  new RegExp(String.raw`\b(?:should not|shouldn't|must not|mustn't|not allowed to|not supposed to) (?:be able to )?(?:${REACH}|export)\b`),
  after(PERSON, `(?:${REACH})(?:s|ing)? (?:each other's|(?:another|other|someone else's) (?:${PERSON}))`, 30),
  after(`${REACH}|get|getting|call|log ?in|enter|work|works|possible`, 'without (?:an? |the |any )?(?:password|log ?in|logging in|auth\\w*|permissions?|token|account)', 60),
  /\b(?:is_?admin|role|user_?id|price|permissions?)\b.{0,30}\b(?:from|in|via|through) (?:the )?(?:request|body|payload|query string|url|post data|user input)\b/,
  new RegExp(String.raw`\b(?:${REACH}|export)\b.{0,40}\b(?:belong(?:s|ing)? to|owned by|of) (?:other|another|someone|somebody|different)\b`),
  new RegExp(String.raw`\b(?:check|verify|ensure|make sure|confirm|guarantee)\b.{0,40}\b(?:only|just) (?:\w+ ){1,4}(?:can|may|could|should be able to|(?:are|is) allowed to|have access|has access)\b`),
  /\b(?:verif\w+|validat\w+|check\w*|sure|prove)\b.{0,40}\b(?:really |actually |truly )?(?:comes?|came|is|are|sent) (?:really |actually )?(?:from|by) (?:paypal|stripe|razorpay|the (?:provider|gateway|bank)|github|whom|who)\b/,
  after(`(?:${PERSON}) (?:\\S+ ){0,4}(?:can|could|able to|should not|shouldn't)`, `(?:${REACH}) (?:${OTHERS} )?(?:${PERSON}|(?:the )?(?:admin|billing|restricted|internal|private)|\\w+ b's)`, 20),
  after(`(?:${PERSON})(?: \\w+){0,3} can|can (?:${PERSON}|an? \\w+)`, `(?:${REACH}) (?:the )?(?:${OTHERS} \\w*'s|${OTHERS} (?:users?|customers?|tenants?)\\b|admin)`, 30),
  near(String.raw`charged?|billed|debited|refund(?:s|ed)?|payments?|payouts?|invoices?|captured|credit cards?`, 'twice|two times|multiple times|thrice', 40),
  /\bdouble[- ](?:charg\w*|refund\w*|payments?|billing)\b/,
  // Architecture, data design and plans
  /\b(?:design|redesign|best|plan|propose|suggest|recommend|choose|define|review|evaluate|improve|decide|need|overall|target|system)\b.*\barchitecture\b|^architect\b/,
  new RegExp(String.raw`(?:^|\b(?:to|me|us|let's|and|please)\s+)(?:re)?design\s+(?!system\b)(?:\S+\s+){0,6}?(?:${BUILT})\b`),
  /\b(?:need|want|write|create|propose|prepare|give me|make) (?:me |us )?(?:an? |the )?(?:\w+ )?design (?:for|of)\b(?!.*\b(?:page|button|logo|banner|card|screen|modal|icon)\b)/,
  /\bhow (?:do|should|would|can|could|to) (?:we |i |you )?(?:best |safely )?(?:roll ?out|cut over|migrate|phase out|decommission|release|launch)\b/,
  /\barchitecture (?:proposal|document|doc|plan|decision|review|overview)\b/,
  /^(?:re)?design how\b|^(?:re)?design (?:\S+ ){0,6}(?:that|which) (?:can |will |should |must )?(?:handle|scale|support|survive)s?\b/,
  /\b(?:database|db|schema|system|data model|table) design\b/,
  after('work out|propose|suggest|decide|define|figure out|come up with|design|want|need', String.raw`(?:table|database|db|data|schema) (?:structure|layout|model)|(?:db|database) schema|schema (?:for|i can)`, 60),
  /\b(?:data ?model|database|schema|(?:table|data|db) structure|architecture) (?:should |would |could )?(?:look|be (?:like|organi[sz]ed|structured|designed))\b/,
  after(String.raw`how (?:should|would|do|can|could) (?:we|i|you|one) (?:best )?(?:model|structure|shard|partition|architect|lay out|split|break)`, String.raw`permissions?|data|tables?|databases?|tenants?|schemas?|services?|events?|roles?|systems?|platform|monolith|backend`, 40),
  /\b(?:choose|decide|pick|compare|which|should)\b.*\b(?:microservices?|monolith|databases?)\b(?! (?:controller|class|file|module|component))/,
  /\b(?:split|break)\w*(?: up)? (?:\S+ ){0,4}monolith(?! (?:controller|class|file|module|component))\b/,
  /\b(?:plan|design|execute|perform|prepare)\b.*\bmigrat(?:e|ion)\b/,
  /\bmigrate\b(?!.*\b(?:typescript|(?:files|components|scripts|screens|classes)\b)).*\b(?:database|platform|application|project|codebase|monolith|from \S+ to)\b/,
  after(String.raw`migrat\w+|mov(?:e|ing)|shift(?:ing)?|switch(?:ing)?`, `(?:to|onto) (?:\\S+ ){0,2}(?:${PLACES})(?! s3)`, 80),
  /\bmerge\b.{0,40}\bdatabases\b/,
  /\bupgrade\b.*\bfrom\b.*\bto (?:\S+ )?v?\d+\b(?!\.\d)/,
  /\b(?:no|zero|minimal|minimum|without|max(?:imum)?(?: \S+){0,2}) (?:any )?down ?time\b/,
  near(String.raw`plan(?:ning)?|roadmap|strategy|runbook`, String.raw`migrat\w+|roll-?outs?|roll-?backs?|cut-?over|phases?|phased|deprecat\w+|disaster recovery|risks`, 70),
  new RegExp(String.raw`^(?:plan${NOT_A_PROJECT_PLAN}|(?:need|want|write|create|make|draft|prepare|propose|outline|suggest|give me)\s+(?:(?:me|us|a|an|the|\w+)\s+){0,4}(?<!(?:subscription|pricing|billing|payment|premium|free|basic|meal|floor|training) )plan${NOT_A_PROJECT_PLAN})\b`),
  /\bplan (?:it|this|that) out\b|\bplan the (?:whole|entire|architecture|move|release|launch)\b/,
]

// ── Complex ─────────────────────────────────────────────────────────────────

const REWORK = String.raw`refactor\w*|rewrit\w+|restructur\w+|split\w*|break\w*(?: up)?|reorgani[sz]\w+|convert\w*|migrat\w+|port|replac\w+|mov(?:e|ing)|pull|extract\w*|rework\w*|rebuil\w+|modulari[sz]\w+|decoupl\w+|consolidat\w+|unify|merge|remov\w+|swap|separat\w+|untangle`
const PARTS = String.raw`modules|services|packages|screens|components|files|classes|callers?|usages?|pages|endpoints|controllers|apps|repos(?:itories)?|widgets|views|layers|slices|libraries|microservices|plugins|places|scripts|jobs|steps|stages|handlers`
const SCALE = String.raw`entire|whole|every ?where|every (?:\w+ )?(?:class|file|service|module|screen|component|caller|call|usage|page|endpoint)|all (?:of )?(?:our |the |its |your )?(?:\w+ ){0,3}(?:${PARTS}|code)|across|codebase|monolith|large|modules|\d{2,} (?:\w+ ){0,2}(?:${PARTS}|tables)|\d{1,3}[,.]?\d{3}[ -]?lines?|\d+k[ -]lines?|god (?:class|object)|into (?:\w+ ){0,3}(?:modules|services|packages|layers|libraries)|into .{0,40}(?:services|modules|layers)|(?:the |our |its |all )?(?:[5-9]|\d{2,}) (?:\w+ ){0,2}(?:${PARTS})|into (?:one|a single) \w+|(?:rest|rest api|endpoints?|soap) (?:\w+ )?to (?:graphql|grpc|rest)|(?:shared|common|single) (?:\w+ )?(?:package|library|module|service)|(?:from|by|in|for) \d+ (?:\w+ ){0,3}(?:${PARTS})`
const BUILD = String.raw`implement|build|create|develop|add|introduce|support|make|extend`
const FEATURE = String.raw`offline (?:mode|sync\w*|support|first)|real-?time (?:\w+ )?(?:collab\w*|sync\w*|editing)|collaborative|multi-?(?:lang\w*|tenan\w*|region)|i18n|internationali[sz]ation|role.based \w+|end.to.end(?! tests?)|resumable|chunk(?:s|ed|ing)?|real.?time|high availability`

/** Known hard problems and wide changes. */
export const COMPLEX: readonly RegExp[] = [
  /\brace[- ]conditions?\b|\b(?:the|a|this|known) race\b|\brace (?:between|where|when)\b|\b(?:dead|live)-?locks?\b|\bthread.?saf\w+|\bthread pool\b|\block(?:ing)? order\w*|\bcircular (?:dependenc\w+|imports?)\b|\bcomplex bug\b|\bdata corruption\b/,
  near(String.raw`concurren\w+|starvation`, String.raw`fix|safe|issues?|bugs?|problems?|correct|control|proper\w*|writes?|access|panic|under load`, 60),
  /\b(?:at the same (?:time|second|moment|instant)|simultaneously|at once)\b.*\b(?:overwrit\w*|both|fix|safe|wrong|duplicat\w*|lost|negative|double)\b|\b(?:workers?|threads?|process\w*|requests?|jobs?|people|users?|tasks?)\b.{0,60}\b(?:at the same (?:time|second|moment|instant)|simultaneously|at once)\b/,
  /\b(?:two|2|both|multiple|several) (?:\w+ ){1,3}.{0,40}\b(?:at once|at the same (?:time|moment)|simultaneously|in parallel)\b|\bthe last (?:one|item|seat|ticket|unit|piece) at once\b/,
  /\b(?:two|2|both|multiple|several|many) (?:\w+ ){1,3}.{0,20}\b(?:edit|update|change|write|book|buy|sell|take|reserve|approve)\w* (?:to )?the same\b/,
  /\boverwrit\w+ each other\b|\bdouble (?:bookings?|reservations?|spend\w*)\b|\b(?:goes|going|went) negative\b/,
  /\bleak(?:s|ing|age)?\b|\bhits? \d+ ?gb\b|\bnever (?:get |gets |be |being )?(?:cleaned up|freed|released|garbage collected)\b|\b(?:out of|exhaust\w*) (?:memory|ram|heap|connections|file descriptors)\b|\b(?:files?|uploads?|exports?|imports?|dumps?|tables?) of \d+ ?(?:gb|tb|million)\b|\boom(?:.?kill\w*)?\b/,
  /\b(?:memory|heap|ram)\b.{0,40}\b(?:grow\w*|climb\w*|increas\w*|keeps|goes up|exhaust\w*|killed)\b/,
  after(REWORK, SCALE, 140),
  /\b(?:across|multiple|several|many)\b.{0,20}\b(?:modules|services|packages|repos|repositories)\b|\bmulti-module\b/,
  after('implement|build|add|create|introduce|support|refactor\\w*|share', String.raw`across (?:\S+ ){0,3}(?:web|apps?|backend|frontend|mobile|platforms?|clients?|api|codebase|stack)`, 100),
  after(BUILD, FEATURE, 60),
  after(BUILD, '(?:to|in|for|across) (?:the |our )?(?:whole|entire) \\w+', 60),
  /\bupgrade\b.*\bfrom \S+ to (?!\S*\d+\.\d+\.\d)\S+/,
  /\b\d+(?:[.,]\d+)? ?(?:k|m|million|thousand|billion|lakh) (?:\w+ )?(?:rows|records|lines|files|entries|events|requests|messages|products)\b/,
  after('implement|build|create|develop|design', String.raw`\w+ (?:system|engine|platform|framework)`, 12),
  after(BUILD, String.raw`across [^,]+, .*\band`, 60),
  // A feature with a list of parts
  /\b(?:implement|build|create|develop)\b.{0,60}\b(?:feature|module|system|platform|portal|engine|workflow|app)\b.{0,10}\bwith\b(?:[^,]+,){2,}.*\band\b/,
  /\b(?:implement|build|create|develop)\b.{0,60}\b(?:feature|module|system|platform|portal|engine|workflow|support|mode|app)\b[^:]{0,40}:(?:[^,]+,){3,}/,
  /\b(?:implement|build|create|develop)\b[^:]{0,80}:(?=(?:[^,]+,){3,})(?=.*\b(?:jobs?|workers?|queue|retr(?:y|ies)|progress|notif\w+|audit|webhooks?|schedul\w+|pdf)\b)/,
]

/** Slow software. Work on it is complex, unless it is only now and then and nobody knows why. */
export const SLOW: readonly RegExp[] = [
  /\b(?:optimi[sz]e|improve|tune|profile)\b.*\b(?:performance|speed|latency|throughput|quer(?:y|ies)|load time|memory|start-?up|render\w*)\b/,
  /\bperformance (?:optimi[sz]ation|issues?|problems?|tuning|bottlenecks?)\b|^speed up\b|\bprofile (?:it|this|the)\b/,
  /\b(?:is|are|too|very|so|really|runs?|loads?|super|extremely) (?:\w+ )?slow(?:ly)?\b/,
  /\b(?:takes?|took|taking|waits?|needs)\b.{0,30}\b\d+(?:[.,]\d+)? ?(?:s|secs?|seconds|mins?|minutes|hours?|hrs?)\b/,
  after(String.raw`bring|get|make|reduce|cut|target|keep|down|should be`, String.raw`(?:under|below|less than|within|to) \d+(?:[.,]\d+)? ?(?:ms|milliseconds|s|secs?|seconds|mins?|minutes)`, 60),
  /\bmake (?:\S+ ){1,6}(?:much |really |a lot )?fast(?:er)?\b|\b(?:much|way) faster\b|\blag(?:s|gy|ging)\b|\bn ?\+ ?1s?\b|\b\d{3,}\+? queries\b|\bbundle (?:size|is)\b.{0,30}\b(?:\d|big|large|huge|reduce)|\b(?:\d+ ?)fps\b|\bre-?render (?:storm|issues?)|\bfix the re-?renders\b/,
  /\bstutter\w*\b|\bjank\w*\b|\bspik(?:es?|ing) to \d|\bhot (?:spots?|path)\b|\bframe (?:times?|rates?)\b|\bblow(?:s|ing)? up (?:the )?(?:memory|ram)\b|\bmemory (?:blow|usage)\b|\bprofile and\b/,
]

// ── Unexplained ─────────────────────────────────────────────────────────────

const FAULT = String.raw`logged out|twice|fail\w*|hang\w*|fr(?:ee|o)z\w*|stop\w*|skip\w*|break\w*|crash\w*|blank|empty|wrong|stale|[45]\d\ds?|disconnect\w*|missing|nothing|drop\w*|duplicat\w*|slow\w*|errors?|restart\w*|white screen|mixed|ignored|off by|lost|los(?:e|es|ing)|vanish\w*|disappear\w*|never|not|\w+n't|dies?|stuck|kicked|old|reboots?|exits?|reset\w*|shifted|pink|black|garbled|redirected|loops?|differ\w*|late|100 ?%|spikes?`
const RARELY = String.raw`randomly|at random|(?:1|one|once|twice|two|three) (?:in|of|out of|in every|per|an?|every) (?:every )?(?:\w+ )?(?:\d+|two|five|six|ten|twenty|fifty|hundred|day|week|hour|night|month)|\d+(?:\.\d+)? ?% of|few times (?:a|per) \w+|every (?:few|couple of) (?:\w+ )?(?:days|hours|minutes|runs|weeks)|once or twice|on (?:some|certain) \w+|(?:every|each|on) (?:night|morning|evening|mon|tues|wednes|thurs|fri|satur|sun|weekend)s?(?:days?)?`
const ELSEWHERE = String.raw`(?:works?|fine|ok|okay|good|correct|passes|runs?) (?:\w+ )?(?:in|on|from|with) (?:the |my |our |a )?\S+`
const SOME = String.raw`(?:only )?(?:for|on|from|in|of) (?:some|certain|a few|one specific|one|specific) (?:\S+ ){0,3}(?:users?|people|customers?|devices?|phones?|iphones?|days?|nights?|runs?|agents?|numbers?|accounts?|laptops?|browsers?|machines?|clients?|weeks?|orders|invoices|requests|rows|records|cases|files|tenants?)`

export const UNEXPLAINED: readonly RegExp[] = [
  /(?:^|\b(?:to|me)\s+)debug\b|\broot cause\b|\brca\b|\b(?:investigate|diagnose|troubleshoot)\b|\bdig (?:in|into|deeper)\b|\bget to the bottom\b/,
  /\b(?:find|figure|work|track|trace|tell me|understand|know|see|look into)\b.{0,25}\b(?:why|the (?:actual |real |exact )?(?:cause|reason)|where (?:it|this|they) (?:dies|goes|comes|breaks|gets|fails)|how (?:it|this|that) (?:happens|happened))\b|\bfind (?:out )?how\b/,
  /\bwhat (?:could|can|might|would) (?:cause|be causing)\b|\bwhat(?:'s| is)? ?(?:\w+ )?(?:going on|causing|happening)\b|\bno (?:idea|clue) (?:why|what|how|where)\b/,
  /\b(?:sometimes|occasionally|intermittent(?:ly)?|sporadic(?:ally)?|flaky|now and then|every so often|once in a while|from time to time|at odd (?:hours|times))\b/,
  near(RARELY, FAULT, 90),
  near(SOME, FAULT, 90),
  // Right in one place, wrong in another
  after(ELSEWHERE, 'but', 40),
  /\b(?:in|on|from) (?:the |my |our )?\S+ (?:and|but|vs\.?) .{0,60}\b(?:in|on|from) the\b.{0,60}\b(?:differs?|different|find out|why)\b/,
  /\b(?:everybody|everyone|all|most|the) (?:the )?(?:else|others?|rest|users|customers|people|clients)(?: \w+)? (?:is|are|works?|seems?) (?:\w+ )?(?:fine|ok|okay|good|normal|unaffected)\b/,
  after('only', String.raw`(?:on|for|in|from|with) (?:\S+ ){0,2}(?:devices?|ios|android|safari|firefox|samsung|iphones?|certain|some|tenants?|windows|linux|mac)`, 20),
  /\b(?:green|pass\w*|fine|ok|works?) (?:alone|individually|separately|one by one|by itself|by themselves|on (?:its|their) own)\b/,
  /\bonly (?:on|after|when|for|at) the (?:first|second|third|last)\b|\b(?:first|second|third) (?:\w+ )?only\b|\bonly (?:happens|crashes|fails|breaks|appears|occurs)\b|[,.;] *why\??$/,
  /\b(?:nobody|no one|we|i)(?: have| has)? (?:changed|touched) (?:anything|nothing|any code)\b|\b(?:nothing|no code) (?:was |has |has been )?(?:changed|deployed)\b/,
  /\bsome (?:\w+ ){1,3}(?:never|do(?:es)?n'?t|do not|are ?n'?t|are not|just|go missing|disappear)\b/,
  after('why (?:does|do|is|are|did|would)', `chang\\w*|jump\\w*|differ\\w*|increas\\w*|decreas\\w*`, 60),
  /\bi (?:can )?(?:see|find) (?:no|nothing)\b|\bfind (?:the |a )?(?:reason|cause|culprit)\b/,
  // By itself, after a while, different each time
  /\b(?:reboots?|restarts?|stops?|exits?|dies|crash\w*|closes?|turns? off|disconnects?|hangs?|freezes?)\b.{0,30}\b(?:by itself|on its own|after (?:a while|some time|a few|several|between|about|\d+) ?(?:\w+ )?)/,
  /\b(?:different|other|changing) (?:\S+ ){1,4}(?:on |in )?(?:every|each) (?:\w+ )?(?:run|time|call|request|execution)\b/,
  /\b(?:find|figure|work) out (?:what|which|where|why|who)\b|\bwhere (?:do|should|would) i (?:even )?(?:start|look|begin)\b|\b(?:do not|don't|dont|doesn't|didn't) (?:really )?(?:know|understand|get|see) (?:why|what|how|where|which)\b|\bnone of us can\b/,
  /\b(?:some|one|certain|a few|a couple of) (?:\S+ ){0,4}(?:users?|people|customers?|devices?|phones?|days?|runs?|requests?|numbers?|agents?)\b.{0,90}\b(?:others?|not all|the rest|never)\b/,
  /\b(?:can(?:'t|not| not)|cant|could(?:n't| not)|couldnt|never|unable to|not able to|managed to|hard to|impossible to)\b.{0,25}\b(?:reproduc\w*|replicate|trigger (?:it|this)|repro)\b/,
  /\b(?:works?|pass\w*|fine|runs?|ok)\b.{0,40}\b(?:locally|on my (?:machine|laptop|mac|pc|side)|for me|in isolation|one by one)\b|\bnever (?:on|in|locally|for) ?/,
  /\b(?:nothing|no errors?|no trace) in (?:the |my |our )?(?:\S+ )?(?:logs?|crashlytics|sentry|console|metrics|laravel\.log)\b|\blogs? (?:shows?|says?|has|have) nothing\b|\bnobody knows\b/,
  /\bsame (?:code|config|version|payload|input|data|params|image|query)\b.{0,40}\bsame\b|\bno (?:clear |obvious )?pattern\b|\bi'?m lost\b|\bmakes no sense\b|\bfor no (?:apparent |obvious |good )?reason\b/,
  /\b(?:can't|cannot|cant|couldn't) (?:find|see|figure|work out|understand|explain|spot)\b.{0,30}\b(?:pattern|why|cause|reason|it|which|what|out)\b/,
]

const LAYERS =
  /\b(?:api|backend|server|workers?|frontend|client|web|mobile|ios|android|admin|database|local db|queue|e?mails?|pdf|cli|gateway|scheduler|s3|sms|push|background job|websockets?|(?:settings |admin )?ui|audit)\b/g
const MAKES = new RegExp(String.raw`\b(?:${BUILD}|convert|move|replace|rework|rebuild|stream|unify)\b`)
const MANY_LAYERS = 3

/** Reaches through the whole stack: at least three different parts of it are named. */
export const isWide = (text: string): boolean =>
  MAKES.test(text) && new Set(text.match(LAYERS)?.map(one => one.replace(/s$/, ''))).size >= MANY_LAYERS

const has = (patterns: readonly RegExp[], text: string): boolean => patterns.some(pattern => pattern.test(text))

/** The tier that the words of one piece of work point to; undefined when none do. */
export const tierFromSignals = (text: string): Tier | undefined => {
  if (has(CRITICAL, text)) return 'critical'
  if (has(COMPLEX, text) || isWide(text)) return 'complex'
  if (has(UNEXPLAINED, text)) return 'debug'

  return has(SLOW, text) ? 'complex' : undefined
}
