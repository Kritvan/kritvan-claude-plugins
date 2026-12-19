/** Sorts a prompt into a tier with local rules: no model call, nothing kept. */

import { isBlockedText } from './outcome'
import type { Tier } from './policy'
import { readRequest } from './request'
import { isWide, tierFromSignals } from './signals'

export type Classified =
  /** `isAboutWork`: it only asks about, answers or adjusts what was just done or said. */
  | { kind: 'task'; tier: Tier; isAboutWork: boolean }
  /** `isResuming`: says to go on with the work, not just "thanks" or "yes". */
  | { kind: 'follow-up'; isResuming: boolean }
  /** `tier`: set when the complaint itself names work above normal. */
  | { kind: 'unsolved'; isBlocked: boolean; tier?: Tier }

const ORDER: readonly Tier[] = ['simple', 'normal', 'debug', 'complex', 'critical']
export const isAbove = (one: Tier, other: Tier): boolean => ORDER.indexOf(one) > ORDER.indexOf(other)

const LONG_PROMPT = 1_500
const HEAD = 2_500
const TAIL = 1_500
/** Past this, the middle of a prompt is not looked at: it is a paste. */
const MAX_PROMPT = 100_000

const FILLER =
  /^(?:(?:please|pls|plz|kindly|just|quickly|quick (?:question|one|thing)|simple request|small (?:thing|one|request)(?: maybe)?|now|ok(?:ay)?|hey|hi|hello|also|first|next|then|after that|oh|btw|so|and|but|guys|team|sir|can (?:you|u|we)|could (?:you|u|we)|would you(?: mind)?|will you|help me(?: to)?|let'?s|(?:i|we)(?:'d| would)? (?:need|want|like|have)(?: you)? to|need to|want to|try to|go ahead and|you should|while you(?:'re| are) (?:there|at it))\b[\s:,.!]*)+/

const VERB = String.raw`add|adjust|apply|build|bump|cache|cancel|center|centre|change|check|clean|close|configure|connect|convert|create|debug|decide|delete|deploy|design|dig|disable|document|double.?check|drop|enable|expose|extract|figure|find|fix|force|generate|give|go through|handle|hide|hook|implement|improve|increase|install|integrate|investigate|lazy|limit|log|look|make|merge|migrate|move|open|optimi[sz]e|plan|prepare|profile|propose|pull|purge|push(?! notif)|put|read(?= (?:the|that|this|it)\b)|load|port|rebuild|redesign|redo(?= (?:the|that|this|it)\b)|reduce|refactor|remove|rename|replace|reset|restructure|return|revert|review|revoke|rewrite|rework|rotate|run|scan|send|set|shorten|show|simplify|sort|split|start|stop|store|style|suggest|swap|switch|test|tidy|trace|track|truncate|turn|unify|update|upgrade|use|validate|verify|wipe|wire|work out|wrap|write`

const ARTICLE = String.raw`(?:(?:a|an|the|my|our|this|that|these|those|any|some|me|all)\s+)*`
/** Work on wording and layout of text: simple whatever the text is about. */
const SIMPLE: readonly RegExp[] = [
  new RegExp(String.raw`^(?:fix|correct|check|improve)\s+${ARTICLE}(?:\w+\s+){0,2}(?:grammar|spelling|typos?|punctuation)\b`),
  /^(?:add|write|put)\s+(?:an?|one)\s+(?:\w+\s+)?(?:comment|docstring|docblock)\b/,
  /^commit\b(?!\s+hook)/,
  new RegExp(String.raw`^(?:(?:write|create|generate|suggest|draft|give|need)\s+)?${ARTICLE}(?:(?:good|short|better|one|single|line|one-line|conventional|\w+)\s+){0,3}commit (?:message|msg)\b`),
  /^(?:reword|rephrase|proofread|translate|shorten|paraphrase|alphabeti[sz]e|capitali[sz]e|lowercase|uppercase)\b/,
  new RegExp(String.raw`^(?:make|rewrite|write|say|turn)\s+${ARTICLE}(?:\w+\s+){0,3}(?:(?:sound|more|less|a bit)\s+)*(?:polite(?:ly|r)?|formal|friendl(?:y|ier)|professional(?:ly)?|shorter|clearer|nicer)\b`),
  /^(?:summari[sz]e|tl;?dr|(?:give me|write) an? (?:\w+ )?summary)\b(?!.*\b(?:codebase|repo|repository|architecture|project|system)\b)/,
  new RegExp(String.raw`^(?:format|prettify|re-?indent|sort|indent|align)\s+${ARTICLE}(?:\w+\s+)?(?:code|files?|json|xml|yaml|function|snippet|imports?|sql|html|css|arrays?|keys|lines?|list|words|names|entries|text|query|object)\b`),
  /^format\s+(?:\w+\s+){0,3}as\b/,
  /^(?:remove|strip|fix|clean|correct|count)\b.*\b(?:from|in) (?:this|the following) (?:sentence|text|list|paragraph|string|message|email|line)\b/,
  /^(?:(?:an?|the)\s+)?(?:\w+\s+)?(?:names? for|(?:command|shortcut|syntax|hotkey|flag) (?:to|for))\b/,
  /^(?:convert|how (?:many|much) (?:is|are)?)\s+\d[\d.,]*\s+\w+\s+(?:to|in|into)\s+\w+$/,
  /^(?:an? )?(?:cron|crontab|regex|regular|glob|date format)\s+(?:expression|pattern|schedule|string)?\s*(?:for|to|that)\b/,
  /^(?:(?:a|an|some)\s+)?(?:better|nicer|clearer|shorter|another|friendlier)\s+(?:wording|phrasing|word|name|title|way to (?:say|write))\b/,
  new RegExp(String.raw`^(?:make|rewrite)\s+${ARTICLE}(?:\w+\s+){1,4}(?:sound|read|look)\s+(?:less|more|a bit)\b`),
  /^(?:turn|put|rewrite|condense|compress)\s+(?:\w+\s+){0,3}(?:into|in|as|to)\s+(?:\w+\s+){0,3}(?:sentences?|lines?|paragraphs?|bullets?|words)\b/,
  /^(?:\w+\s+)?(?:one|two|three|four|five|\d+)\s+(?:\w+\s+)?(?:bullets?|sentences?|lines?|words?)\b/,
  /^(?:a )?(?:short|quick|brief|one.line)\s+(?:summary|explanation|answer|description)\b/,
  /^(?:run )?(?:prettier|gofmt|black|clang-format)\b/,
  new RegExp(String.raw`^(?:turn|convert|change|put)\s+${ARTICLE}(?:\w+\s+){0,4}(?:(?:in)?to|into)\s+${ARTICLE}(?:bullet|numbered|markdown|double quotes|single quotes|const|let|camel|snake|kebab|upper|lower|title)\b`),
  /^(?:give|suggest|need|find|pick|what(?:'s| is|s)?)\b.{0,20}\b(?:\w+\s+)?(?:names?|regex|one.?liner|synonym|title)\s+(?:for|to|that)\b/,
  /^rename\b(?!.*\b(?:everywhere|across|entire|all|table|column|database)\b)/,
]
/** Tests and documents are ordinary work, whatever they cover. */
const TESTS_AND_DOCS = new RegExp(
  String.raw`^(?:write|add|create|generate|update|extend|document|fix)\s+${ARTICLE}(?!(?:\w+\s+){0,3}(?:plan|design|architecture|proposal|runbook)\b)(?:[\w-]+\s+){0,3}(?:tests?|docs?|documentation|docblocks?|readme|changelog|comments?|docstrings?|seeders?|mocks?|stories|story|swagger|openapi|release notes?)\b`,
)

/** Questions that look something up, in general or in this project. */
const LOOKUP =
  /^(?:what(?:'?s| is| are| does| do)|who|which|(?:when|where)(?:'s| is| are| do| does| should| would| can| to)|how (?:do|does|to))\b/
/** More ways to ask about a subject, read as simple only when it is a general one. */
const CONCEPT =
  /^(?:whats?|why|how|when)\b(?! about\b| (?:i|we) (?:want|need)\b)|^(?:explain|describe|compare|tell me about|(?:the )?difference between|(?:the )?pros and cons)\b|^(?:is|are|does)\b(?!.*\b(?:the|you|it|that|there)\b)|^(?:is|are) (?:there (?:an?y? )?(?:\w+ )?(?:difference|reason|way|equivalent)|it (?:better|ok|bad|good|safe) (?:practice )?to|it \w+ or \w+|\S+ or \S+)\b|^\S+ (?:vs\.?|versus|or) \S+/
/** "What is a deadlock": a definition, even of something serious. */
const DEFINITION =
  /^(?:whats?|what'?s|what (?:is|are|does)|explain|define|meaning of)\s+(?:(?:an?|the|meaning of|what|is|are)\s+)*(?!(?:wrong|going|happening|causing|broken|this|that|it)\b)(?:\S+\s*){1,4}(?:mean|do|used for)?$/
/** "On the orders page add ...": says where before it says what. */
const PLACE = new RegExp(String.raw`^(?:(?:in|on|at|for|inside) (?:the|our|my|this) (?:\S+ ){1,4}|[\w.+#-]{2,20}: ?)(?=(?:${VERB}) )`)
const IN_SUBJECT = /^(?:in|with|for|on) [\w.+#/ -]{1,30}, (?=what|when|how|why|is |are |which|should|does|do |can )/
const TROUBLE =
  /\b(?:wrong|broken|errors?|bugs?|issues?|problems?|fail\w*|crash\w*|slow|down|stuck|not working|production|prod)\b/
const PROJECT =
  /\b(?:this|these|those|our|my|we|us|here)\b|\bthe (?:\w+ ){0,2}(?:module|page|file|component|controller|function|class|code|codebase|repo|project|app|site|endpoint|table|flow|service|branch|test)s?\b/
/** Asks for a decision or a way to do something, so what it is about matters. */
const ADVICE =
  /\b(?:best|better|should|recommend\w*|choose|architect\w*|strategy|plan|migrate|upgrade)\b|\bhow (?:do i|to|can|would)\b|\bdesign (?:an?|the)\b/
/** Choosing between features of a language is a lookup, not a decision about a project. */
const WHEN_TO_USE = /^when (?:should|would|do|to) (?:i |we |you )?(?:use|pick|choose|prefer)\b|^(?:what|when).*\b(?:vs\.?|versus)\b/
/** "Shorter please" adjusts an answer; it is no task by itself. */
const FRAGMENT_WORDS = 4
const LOOKUP_WORDS = 12
const CONCEPT_WORDS = 25

/** An instruction that follows a question: "... and add it to the page". */
const ACTION = new RegExp(String.raw`^(?:${VERB})\s+(?!(?:in|for|of|on|with|vs)\b)\S`)
const NEED =
  /\b(?:needs?|(?<!\b(?:just|only) )wants?|should|must|has to|have to|missing|would like|please|pls|fix|request(?:ed)?|todo)\b/
/** Something is wrong: a bug report asks for a fix without saying so. */
const FAULTY =
  /\b(?:wrong|broken|errors?|bugs?|issues?|problems?|fail\w*|crash\w*|undefined|null|missing|overlap\w*|cut off|twice|blank|stuck|too (?:big|small|long|short|slow)|(?:does|do|is|are|was|will|can|did)(?:n'?t| not) (?:\w+ )?(?:work|show|close|open|load|save|update|appear|fit|send|return|display|match|render|start|respond|scroll|submit|includ|wrap)\w*|(?:doesnt|dont|isnt|wont|cant) (?:work|show|close|open|load|save|update|appear|fit|send|return|display|match|render|start|respond|scroll|submit|includ|wrap)\w*)\b/

const EXPLAINS = /^(?:i|we|someone|somebody|there)(?:'\w+)? (?!(?:need|want|would like|must|have to|should)\b)/
/** Names the thing to make, without a verb: "sql query to ...", "export button on ...". */
const NEW_THING =
  /^(?:an? )?(?:[\w-]+ ){0,4}(?:script|query|sql|function|button|component|page|endpoint|command|template|hook|form|modal|dropdown|filter|column|report|widget|table|chart|cron(?: job)?|regex|helper|middleware|migration) (?:to|for|that|which|on|in|with)\b/
const isInstruction = (clause: string): boolean =>
  ACTION.test(clause) || TESTS_AND_DOCS.test(clause) || NEW_THING.test(clause)

const NEGATED = /^(?:do not|don't|dont|no need|never|not(?! (?:fixed|working|solved|resolved|helping|good|right)\b)|without)\b(?! (?:\w+ )?(?:know|understand|get why|see why)\b)/
/** How to answer, not what to do. */
const STYLE =
  /^(?:please|(?:just )?the general idea(?: please)?|(?:(?:answer|reply|respond)\s+)?(?:in |with |keep it )?(?:(?:one|two|three|a few|\d+)\s+(?:short\s+)?(?:lines?|sentences?|words?|paragraphs?|bullets?)|short|brief(?:ly)?|concise(?:ly)?|simple words|(?:a )?(?:short|small|quick) (?:answer|example)s?|give (?:it |me )?back)(?: please| max| only)*)$/
const CONTRAST = /\b(?:instead of|rather than|without(?! (?:an? |the |any )?(?:where|down ?time)\b))\b[^,]*/

/** The words that open a question. */
const ASKS =
  /^(?:what|why|how|who|which|when|where|is|are|was|were|does|did|has|have|can|could|should|would|will|explain|describe)\b/
/** Points back at the conversation: early "it" or "that", "you chose", "the new schema". */
const REFERS =
  /^(?:what (?:about|if|else)|why not)\b|^(?:\S+ ){0,3}(?:it|that|they|them)\b|\b(?:this|these|those|above|previous|previously|earlier|your)\b|\b(?:did|have|had|are|were) you\b|\byou (?:just|said|mentioned|changed|made|used|chose|wrote|added|did)\b|\bthe (?:new|old|changes?|plan|approach|solution|fix|refactor\w*|diff|(?:first|second|third|last|next|other) (?:one|step|option|part))\b/
/** The same for an instruction or an answer, where "this" may be something new. */
const REFERS_TO_WORK = new RegExp(
  [
    String.raw`\byour\b(?! own\b)|\byours\b`,
    String.raw`\byou (?:just |already |also |have |had |'ve )*(?!need\b)(?:\w+ed|made|did|wrote|chose|gave|said|built|left|put|kept|sent|set|did|broke|found|showed|picked)\b`,
    String.raw`\b(?:do|use|apply|repeat) (?:\w+ )?the same\b|^keep the same\b|\bsame (?:for|approach|way|thing|pattern)\b`,
    String.raw`\bthe (?:remaining|rest(?! of (?:the |our )?users)|others?(?! \w)|latter|former|previous|(?:first|second|third|last|next|other) (?:one|two|three|step|option|part|phase|approach|batch|half|question|version))\b`,
    String.raw`\b(?:option|phase|step|variant|approach|point|number|item|alternative) (?:\d+|[a-d]|one|two|three|four)\b`,
    String.raw`\b(?:in|for|on|to|with|from|of|as|like|use|keep|remove|drop|move|change|revert|undo|skip|make) (?:that|those)\b`,
    String.raw`\bkeep the (?:old|current|existing|original|first)\b`,
    String.raw`\binstead\b(?! of)|\bas (?:you|we|i) (?:said|discussed|suggested|agreed|mentioned)\b|\bwe (?:discussed|agreed|talked about)\b|\b(?:before|when|once) (?:we|you) (?:move on|continue|go on|merge)\b`,
    String.raw`\bwhat(?:'s| is|s)? next\b|\bnext steps?\b`,
    String.raw`\bthe (?:plan|changes|diff|refactor|approach|solution|proposal|draft|remaining part)\b`,
  ].join('|'),
)
/** "Fix it": points back, unless the same prompt already said what "it" is. */
const PRONOUN = new RegExp(
  String.raw`^(?:${VERB}|keep|skip|drop|leave|undo|revert|finish|redo) (?:it|them|that|those|both|everything|all of (?:it|them))\b`,
)
/** "Looks good." before the real words. */
const PRAISE =
  /^(?:(?:ok|okay|nice|good|great|perfect|cool|fine|thanks|thank you|thx|awesome|excellent|lgtm|super|(?:looks|sounds) (?:good|great|fine|ok))(?:\s*[,.!]+\s*|\s+(?=but\b|and\b|now\b)|\s*$))+/
/** Chooses, corrects or states a fact: "ok but ...", "use mysql, ...", "it's node 22". */
const SETTLES =
  /^(?:(?:ok|okay|yes|fine|good|nice|great|sure)[\s,.]+)?(?:but|and|also)\b|^(?:use|go with|stick with|take) |^(?:it'?s|they'?re|we(?:'re| are| have| use| only| don'?t)|there(?:'s| is| are| will be)|both of)\b/
const SETTLES_WORDS = 14
const REMARK_WORDS = 14
/** Opens an answer to what the assistant asked. */
const ANSWERS = /^(?:yes|yep|yeah|yup|no|nope|nah|sure|agreed|neither|both|either|whichever|\d[.)] )(?![\w-])|^(?:correct|exactly)(?=[,.!]|$)/

const SENTENCE = /[\n;]+|[.!?]+(?=\s|$)/
/** Joins two pieces of work, not two nouns: a verb or a new subject follows. */
const CLAUSE = new RegExp(
  String.raw`(?:,+|\b(?:and|then|but|also|plus|oh|while you(?:'re| are) (?:there|at it|in there))\b)[\s,]*(?=(?:(?:and|then|but|also|just|please|pls|now|first|oh|after that|finally|maybe|can you|could you|while you(?:'re| are) (?:there|at it|in there)|to)[\s,]+)*(?:(?:${VERB}|commit|do|don't|dont|do not|no need|format|investigate|explain|tell)\s+(?!(?:in|for|of|on|with|vs)\b)|(?:i|we|there|someone|somebody)(?:'\w+)?\s))|,\s*(?:(?:and|but|also|then)\s+)?(?=(?:the|our|my|one|some) (?:\S+ ){1,6}(?:is|are|was|were|lets?|has|have|should|needs?|can|does|do|keeps?)\b)`,
)
/** Where a question ends and a short aside begins. */
const COMMA = /,+|\b(?:and|then|but|also)\b/

const AGREE = String.raw`(?:ok|okay|k|yes|yep|yeah|yup|sure|no|nope|now|great|good|perfect|please|pls|and|then|right|thanks|thank you|thx|lgtm|approved|correct|cool|nice|alright|fine|agreed|awesome|excellent|(?:sounds|looks) (?:good|great|fine)|makes sense|got it|that works|works for me|(?:go|let's go) with)`
const THING = String.raw`(?:(?:the |your )?(?:first|second|third|last|next|other|former|latter|same|rest|remaining) ?(?:one|ones|two|three|step|option|part|phase|approach|way)?s?|(?:option|phase|step|approach|variant|number|plan) (?:\w+)|it|this|that|them|these|those|both|all(?: (?:two|three|four|five|of them|\d+))?|everything|all of (?:it|them)|(?:the )?(?:plan|rest|changes?|work|refactor\w*|migration|implementation))`
const RESUME = String.raw`(?:(?:please )?(?:continue|go|go on|go ahead|go for it|proceed|carry on|keep going|keep at it|resume|next|move on|finish(?: up)?|ship it)(?: (?:with|to|on|from))?(?: ${THING}| where (?:we|you|it) (?:left off|stopped|were|ended))?(?: of ${THING})?|start (?:with )?${THING})`
const ACT = String.raw`(?:retry|try again|do(?: ${THING}| so)+|(?:fix|finish|run|test|try|apply|undo|revert|redo|implement|build|use|take|pick) ${THING}|${THING}|\d{1,2}(?:(?:,| and|,? ?&) ?\d{1,2})*|[a-d])`
const AGREED = String.raw`(?:${AGREE}\b[\s,.!]*)*`
const AFTERWARDS = String.raw`(?:\s+(?:again|please|pls|now|then|thanks|first))*[\s.!]*`
const FOLLOW_UP = new RegExp(`^${AGREED}(?:${RESUME}|${ACT})?${AFTERWARDS}$`)
const RESUMING = new RegExp(`^${AGREED}${RESUME}${AFTERWARDS}$`)
const FOLLOW_UP_LENGTH = 70

const FIXED =
  /\b(?:works|working|fixed|solved|passing|passes?|green|resolved) (?:now|again|fine|great|perfectly)\b|\b(?:that|it|this) (?:fixed|solved|worked|did it|works)\b|\bno longer (?:fail|crash|happen|break|broken)\w*|\bnot (?:failing|broken|happening|crashing) any ?more\b|\ball (?:the )?(?:tests? )?(?:pass|green)/
const HOWEVER = /\b(?:but|however|still|except|although|though|before|until|then)\b/
/** The whole message says that it did not work. */
const NO_LUCK = new RegExp(
  String.raw`^(?:(?:no|nope|nah|hmm+|but|sorry|ok|okay|well|sadly|unfortunately|bro|sir|man|ugh|again|now|and|still|yet|it'?s|that'?s|this is|it is|that|it|this|is|also|totally|just|even|got|getting|the|a|tried|again|once more|i get|i see|i'm|seeing|exact|exactly|really|much|for me|on my side)[\s,.!]+)*(?:not (?:working|fixed|solved|resolved|helping|good|right|correct|it|there yet)|(?:doesn'?t|does not|didn'?t|did not|won'?t|isn'?t|wasn'?t) (?:work|help|fix|solve|change|do|working|fixed|right)\w*|no (?:luck|change|changes|difference|effect|joy|improvement|success|good)|nothing (?:changed|happened|happens|works|new)|same(?: (?:error|issue|problem|bug|result|thing|story|behaviou?r|output|crash|as before|here))*|broken?|worse|nothing|wrong|fail(?:s|ed|ing)?|crash(?:es|ed|ing)?|useless|[45]\d\d)(?:[\s,.!:(]+(?:again|still|now|yet|either|at all|here|for me|on my side|as before|as earlier|than before|it|anything|this|that|the (?:issue|problem|error|bug)|any ?more|unfortunately|sorry|bro|sir|please|:?\(+))*[\s.!:(]*$`,
)
const COMPLAINT_START =
  /^(?:(?:no|nope|hmm+|but|sorry|ok|okay|and|well|sadly|unfortunately|thanks?)[\s,.]+)*(?:still|same|not|it|it's|its|that|this|now|again|nothing|tried|tested|checked|deployed|reverted|(?:an? )?(?:different|new|another|other) (?:error|issue|problem|exception)|i (?:just )?(?:tried|tested|ran|checked|deployed|reverted|still)|(?:the )?(?:same|error|issue|problem|bug|tests?|build|page|original))\b/
const COMPLAINT =
  /\bstill\b.{0,40}\b(?:not|no|fail\w*|broken|wrong|same|happen\w*|getting|get|there|errors?|crash\w*|see|seeing|stuck|slow|hang\w*|growing|doing|blank|empty|\w+n't|double|duplicate\w*)\b|\b(?:didn't|did not|didnt|doesn't|does not|doesnt) (?:\w+ )?(?:fix|work|help|solve|change|do)\b|\bsame (?:error|issue|problem|bug|result|thing|\w+ (?:error|issue|problem|bug)|as before)\b|\bnot (?:fixed|solved|resolved|working|better|what i)\b|\b(?:doesn'?t|does not|won'?t|didn'?t|can'?t|isn'?t) even\b|\bmade (?:it|this|things|that) (?:\w+ )?worse\b|\b(?:different|new|another) (?:error|issue|problem|exception) (?:now|this time|instead)\b|\b(?:is|are|came|comes) back\b|\bstill (?:nothing|[45]\d\d)\b|^now i (?:get|see|have|got)\b.*\b(?:error|exception|problem|issue|warning|[45]\d\d)\b|\b(?:that|it|this) (?:was|is)(?:n't| not) (?:the (?:problem|issue|cause|reason|right)|it)\b|\b(?:persists?|remains)\b|\b(?:that|it|this) (?:just |also |now )?(?:broke|breaks|messed up|ruined|killed)\b|\b(?:fail|happen|crash|break|broke|stuck)\w* again\b|\b(?:no|zero) (?:change|difference|luck|improvement)\b|\b(?:even |much |a lot )?(?:worse|slower) (?:now|than)\b|\bjust as (?:slow|bad|broken)\b|\bexactly (?:the same|like before)\b/
const YOUR_WORK = String.raw`your (?:\w+ ){0,2}(?:fix\w*|chang\w+|refactor\w*|updates?|solution|code|patch|edits?|version|rewrite|suggestion|migration|index\w*|approach|work|script|query)|you (?:\w+ )?(?:broke|changed|rewrote|touched|refactored|fixed|optimi[sz]ed|deleted|removed|did|said|gave|added|made|wrote)|after (?:that|this|the|your) (?:last |latest )?(?:change|fix|refactor\w*|update|edit|rewrite|deploy)|since (?:you|your|that|the (?:last |latest )?(?:change|fix|refactor|update))`
const BAD = String.raw`still|brok\w+|break\w*|fail\w*|crash\w*|worse|slower|blank|empty|gone|red|\w+n't|not|no longer|nobody|nothing|errors?|wrong|undo|revert\w*|same|again|back|missing|lost|stuck|bad|removed|deleted|broke|just as|deadlock|(?:have|has|is|are|got|with) no`
/** Blames what the assistant did, or says that it used to work. */
const BLAMES = new RegExp(
  String.raw`\byou(?:'ve| have)? (?:just )?broke\b|\b(?:${YOUR_WORK})\b.{0,120}\b(?:${BAD})\b|\b(?:${BAD})\b.{0,120}\b(?:${YOUR_WORK})\b|\b(?:worked|working|fine|green|ok|passing|faster) (?:\w+ )?before\b.{0,100}\b(?:${BAD}|now)\b|\b(?:used to work|worked (?:fine )?(?:yesterday|earlier|until))\b|\bare you sure (?:you|it|this|that)\b.{0,40}\b(?:fix|work|test|solv|correct|right)\w*|\bdid you (?:even|actually|really)\b|\b(?:this|that)(?:'s| is)? not what i\b|\bnot what i (?:asked|meant|wanted)\b|\bi (?:only )?(?:asked|told|said|wanted)\b.{0,80}\b(?:and|but|yet) (?:now )?you(?:'ve)?\b|\bput (?:it|that|them|this) back\b`,
)
/** An instruction or a question about the work, though it has a "not" in it. */
const ADJUSTS = /^(?:(?:ok|okay|hmm+|nice|good|great|looks good|lgtm|yes|and|so)[\s,.]+)*(?:what|why|how|which|can|could|would|will|is|does|do|should|keep|make|use|shorten|rename|add)\b/
const TRIED = /^(?:(?:ok|okay|hmm+|well|thanks?|so)[\s,.]+)*(?:(?:i|we)(?:'ve| have)? (?:just )?)?(?:tried|tested|checked|deployed|reverted|ran)\b/
const COMPLAINT_LENGTH = 700

/** A slash command reaches a turn as markup; turn it back into words. */
const commandWords = (text: string): string => {
  const name = /<command-name>\/?([^<]+)<\/command-name>/.exec(text)?.[1]
  const line = name
    ? `${name} ${/<command-args>([^<]*)<\/command-args>/.exec(text)?.[1] ?? ''}`
    : text

  return name || /^\/[\w:-]+(?:\s|$)/.test(line)
    ? line.replace(/^\/?(?:[\w-]+:)?([\w-]+)/, (_, word: string) => word.replace(/-/g, ' '))
    : line
}

const QUOTED = /(["“])[^"“”\n]{3,}["”]/g

const opened = (clause: string): string => clause.trim().replace(FILLER, '')

const clausesOf = (sentence: string, pattern: RegExp): string[] =>
  sentence
    .split(pattern)
    .map(opened)
    .filter(clause => clause !== '' && !NEGATED.test(clause) && !STYLE.test(clause))
    .map(clause => clause.replace(CONTRAST, ''))

const highest = (tiers: readonly Tier[]): Tier =>
  ORDER[Math.max(...tiers.map(tier => ORDER.indexOf(tier)))] ?? 'normal'

const tierOfClause = (clause: string): Tier => {
  if (SIMPLE.some(pattern => pattern.test(clause))) return 'simple'
  if (DEFINITION.test(clause) && !PROJECT.test(clause)) return 'simple'

  return TESTS_AND_DOCS.test(clause) ? 'normal' : (tierFromSignals(clause) ?? 'normal')
}

type Sentence = {
  tier: Tier
  /** Says something, and asks for nothing: context for another sentence, or an answer. */
  isRemark: boolean
  refersToWork: boolean
  asks: boolean
}

/** Undefined when the sentence is empty, a negation, or only says how to answer. */
const readSentence = (line: string, index: number): Sentence | undefined => {
  const raw = line.trim()
  const sentence = opened(raw).replace(IN_SUBJECT, '').replace(PLACE, '')
  const clauses = clausesOf(sentence, CLAUSE)
  if (clauses.length === 0 || clausesOf(sentence, COMMA).length === 0) return undefined

  // A question is read whole: "let and const" names its subject, not two tasks.
  const words = sentence.split(/\s+/).length
  const follows = clausesOf(sentence, COMMA).slice(1).some(clause => ACTION.test(clause))
  const isDefinition = DEFINITION.test(sentence) && !PROJECT.test(sentence)
  const isAsking = (isDefinition || !TROUBLE.test(sentence)) && !follows
  const isQuestion = isAsking && (LOOKUP.test(sentence) || CONCEPT.test(sentence))
  const isGeneral = isQuestion && words <= CONCEPT_WORDS && !PROJECT.test(sentence)
  const asks = ASKS.test(sentence) && !follows
  const isFirst = index === 0
  const refersToWork =
    REFERS_TO_WORK.test(SIMPLE.some(pattern => pattern.test(sentence)) ? sentence.replace(/:.*$/, '') : sentence) ||
    ANSWERS.test(raw) ||
    (isFirst && PRONOUN.test(sentence)) ||
    (isFirst && asks && REFERS.test(sentence))
  const of = (tier: Tier, isRemark = false): Sentence => ({ tier, isRemark, refersToWork, asks })

  const isUnexplained = !isDefinition && tierFromSignals(sentence) === 'debug'
  if (isGeneral && !isUnexplained && (isDefinition || WHEN_TO_USE.test(sentence) || !ADVICE.test(sentence))) {
    return of('simple')
  }

  // "Write a commit message, I changed the label": the second half only explains the first.
  const explained = clauses.filter(clause => !EXPLAINS.test(clause) || tierOfClause(clause) !== 'normal')
  const parts = isQuestion ? [sentence] : explained.length > 0 ? explained : clauses
  // "It fails for one customer, the rest are fine": the contrast is lost when it is split.
  const isWhole = parts.every(part => !SIMPLE.some(one => one.test(part)) && !TESTS_AND_DOCS.test(part))
  const isOdd = isWhole && tierFromSignals(sentence) === 'debug'
  const tier = highest([...parts.map(tierOfClause), ...(isOdd ? (['debug'] as const) : [])])
  const isLookup = isAsking && words <= LOOKUP_WORDS && LOOKUP.test(sentence)
  if (tier === 'normal' && (isGeneral || isLookup)) return of('simple')

  const needs = words <= FRAGMENT_WORDS ? raw.replace(/\b(?:please|pls|plz)\b/g, '') : raw
  const isRemark =
    tier === 'normal' &&
    !ASKS.test(sentence) &&
    !clauses.some(isInstruction) &&
    !NEED.test(needs) &&
    !FAULTY.test(sentence)

  return of(tier, isRemark)
}

const isComplaint = (text: string): boolean => {
  if (text.length > COMPLAINT_LENGTH) return false
  if (FIXED.test(text) && !HOWEVER.test(text)) return false
  if (NO_LUCK.test(text)) return true

  const lines = text.split(SENTENCE).map(line => line.trim()).filter(Boolean)

  return (
    lines.some(line => COMPLAINT_START.test(line) && COMPLAINT.test(line)) ||
    (TRIED.test(text) && COMPLAINT.test(text)) ||
    (BLAMES.test(text.replace(/\n+/g, ' ')) && !(ADJUSTS.test(text) && !/\b(?:fail\w*|broke\w*|worse|same error|crash\w*)\b/.test(text)))
  )
}

const HAS_WORDS = /\p{L}{2}/u

export const classify = (prompt: string): Classified => {
  const ends = prompt.length > 2 * MAX_PROMPT ? `${prompt.slice(0, MAX_PROMPT)}\n${prompt.slice(-MAX_PROMPT)}` : prompt
  const request = readRequest(commandWords(ends))
  const text = request.text.replace(/[’‘]/g, "'").trim().toLowerCase()
  const words = text.split(/\s+/).length

  // Only machine output: it shows the state of things, and changes nothing about the task.
  if (text === '' && request.material !== '') return { kind: 'task', tier: 'normal', isAboutWork: true }

  if (/^[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\s]+$/u.test(text)) return { kind: 'follow-up', isResuming: false }

  const read = text.length > HEAD + TAIL ? `${text.slice(0, HEAD)}\n${text.slice(-TAIL)}` : text
  if (text.length <= FOLLOW_UP_LENGTH && !NO_LUCK.test(text) && FOLLOW_UP.test(text)) {
    return { kind: 'follow-up', isResuming: RESUMING.test(text) }
  }

  const sentencesIn = (some: string) =>
    some.replace(PRAISE, '').split(SENTENCE).filter(one => one.trim() !== '').map(readSentence).filter(one => one !== undefined)
  // What is quoted for rewording is not the request.
  const bare = sentencesIn(read.replace(QUOTED, '"…"'))
  const isRewording = bare.length > 0 && bare.every(one => one.tier === 'simple' || one.isRemark) && bare.some(one => one.tier === 'simple')
  const sentences = isRewording ? bare : sentencesIn(read)

  const requests = sentences.filter(one => !one.isRemark)
  const highestFound = highest((requests.length > 0 ? requests : sentences).map(one => one.tier))
  // A feature may name its parts over several sentences.
  const found = highestFound === 'normal' && isWide(read) ? 'complex' : highestFound
  const tier = found === 'simple' && text.length > LONG_PROMPT ? 'normal' : found

  if (!isRewording && isComplaint(text)) {
    return {
      kind: 'unsolved',
      isBlocked: isBlockedText(text) || isBlockedText(request.material.slice(-MAX_PROMPT)),
      ...(isAbove(tier, 'normal') ? { tier } : {}),
    }
  }

  // Everything asked for points back at the work, or nothing is asked for at all.
  const isAnswer = ANSWERS.test(text) || (words <= SETTLES_WORDS && (SETTLES.test(text) || SETTLES.test(text.replace(PRAISE, ''))))
  const isAboutWork =
    requests.length === 0
      ? HAS_WORDS.test(text) && (words <= REMARK_WORDS || sentences.some(one => one.refersToWork))
      : (isAnswer || sentences.some(one => one.refersToWork)) &&
        requests.every(one => one.refersToWork || one.asks || (isAnswer && one === requests[0]))

  return { kind: 'task', tier, isAboutWork }
}
