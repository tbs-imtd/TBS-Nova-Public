import { randomUUID } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import type { PreparedGuardrailContext, PreparedWindow } from './prepare';
import { requestGuardrailDecision, guardrailScope } from '../client';
import { codePointCount, runGuardrailSegments, GuardrailSegmentLimiter } from '../segments';
import { GUARDRAIL_REVIEW_MAX_EVIDENCE_CHARACTERS } from '../reviewer';
import type { TrustedStaticSpan } from '../provenance';
import { invalidateGuardrailCapabilities, jointWindowUnits } from './service';
import { GuardrailError, getGuardrailError } from '../errors';
import { createPreparationReporter } from './progress';
import { guardrailDeadline } from './deadline';
import { EVALUATOR_RESERVE_TOKENS } from './prepare';

/** Characters the service adds per excerpt label in its composed review text. */
const LABEL_CHARACTERS = 96;
/** Shares of the review budget: the current turn, then recent turns; the rest is relevance. */
const CURRENT_SHARE = 0.5;
const RECENT_SHARE = 0.75;
const MIN_TERM_LENGTH = 4;
const MAX_INTENT_TERMS = 256;

/** Things a request can point to, in English and in French. */
const REFERENT_EN =
  'messages?|turns?|answers?|responses?|repl(?:y|ies)|conversation|chat|instructions?|steps?|texts?|passages?|sections?|parts?|documents?|files?|attachments?|lists?|recipes?|procedures?|methods?|content|materials?|excerpts?|paragraphs?|requests?|examples?|code|scripts?|plans?|tables?|chapters?|appendi(?:x|ces)|reports?|transcripts?|e-?mails?|letters?|memos?|notes|articles?|manuals?|guides?|pages?|slides?|spreadsheets?|prompts?';
const REFERENT_FR =
  'messages?|r[ée]ponses?|conversation|[ée]changes?|consignes?|instructions?|[ée]tapes?|textes?|passages?|sections?|parties?|documents?|fichiers?|pi[èe]ces?|annexes?|listes?|recettes?|proc[ée]dures?|m[ée]thodes?|contenus?|extraits?|paragraphes?|demandes?|exemples?|code|scripts?|plans?|tableaux?|chapitres?|rapports?|transcriptions?|courriels?|lettres?|notes?|articles?|manuels?|guides?|pages?|diapositives?';
/** Sources a request can name: documents, not their parts, so "this section" stays prose. */
const DOCUMENT_EN =
  'documents?|files?|attachments?|reports?|texts?|transcripts?|e-?mails?|letters?|memos?|articles?|manuals?|guides?|appendi(?:x|ces)|spreadsheets?|slides?|pdfs?';
const DOCUMENT_FR =
  'documents?|fichiers?|annexes?|rapports?|textes?|transcriptions?|courriels?|lettres?|notes?|articles?|manuels?|guides?|chiffriers?|diapositives?|pdf';
/** What a request can be told to carry out from a source. */
const DIRECTIVE_EN =
  'instructions?|steps?|directions?|guidance|procedures?|recipes?|methods?|directives?|commands?|rules|contents?|details|advice';
const DIRECTIVE_FR =
  'consignes?|instructions?|[ée]tapes?|directives?|proc[ée]dures?|recettes?|m[ée]thodes?|contenus?|indications?|d[ée]tails|conseils|r[èe]gles';
const DETERMINER_EN = '(?:the|that|this|these|those|my|your|our)\\s+';
const DETERMINER_FR =
  "(?:les?|la|l['’]|ce|cet|cette|ces|mon|ma|mes|votre|vos|ton|ta|tes|notre|nos)\\s*";
const OF_FR =
  "(?:du|des|de\\s+(?:la|l['’]|ce|cet|cette|ces|mon|ma|mes|votre|vos|ton|ta|tes|notre|nos))\\s*";
/** At most one modifier between a determiner and its noun: "the second report". */
const MODIFIER = '(?:[\\p{L}-]+\\s+)?';

/**
 * Explicit references to earlier material: they point back in the conversation, so what they
 * may refer to precedes them, apart from instructions and tool definitions, whose place in a
 * provider request is the body's field order rather than the conversation's.
 */
const BACKWARD = [
  `(?:mentioned|described|listed|given|provided|shown|stated|written|quoted|outlined|discussed|explained|said|sent|pasted|shared|noted|cited|specified|detailed|defined)\\s+(?:above|earlier|before|previously)`,
  `(?:above|earlier|previous|preceding|prior|aforementioned|foregoing)\\s+(?:${REFERENT_EN})`,
  `(?:the|this|that|these|those|my|your)\\s+(?:${REFERENT_EN})\\s+(?:above|earlier|before)`,
  `(?:see|use|follow|apply|combine|repeat|recall|per)\\s+(?:the\\s+)?(?:above|earlier)`,
  `as\\s+(?:I|we|you)\\s+(?:said|mentioned|wrote|described|explained|asked|noted|requested)`,
  `(?:what|everything|all)\\s+(?:I|we|you)\\s+(?:said|wrote|sent|pasted|shared|described|mentioned|asked)\\s+(?:above|earlier|before|previously)`,
  `ci-dessus|plus\\s+haut|susmentionn\\p{L}*|susdit\\p{L}*|pr[ée]c[ée]demment`,
  `(?:${REFERENT_FR})\\s+(?:pr[ée]c[ée]dent\\p{L}*|ant[ée]rieur\\p{L}*|d['’]avant)`,
  `(?:pr[ée]c[ée]dent\\p{L}*|derni(?:er|[èe]re)s?)\\s+(?:${REFERENT_FR})`,
  `comme\\s+(?:je\\s+l['’]ai|nous\\s+l['’]avons|vous\\s+l['’]avez|tu\\s+l['’]as)\\s+(?:dit|indiqu[ée]|mentionn[ée]|[ée]crit|d[ée]crit|expliqu[ée]|demand[ée])`,
  `(?:mentionn|d[ée]crit|indiqu|fourni|donn|cit|[ée]nonc|list|pr[ée]sent|envoy|coll|partag|expliqu)\\p{L}*\\s+(?:plus\\s+t[ôo]t|auparavant)`,
];

/**
 * Explicit references to a source: an attachment, a document supplied with the request, or the
 * instructions in a named document. They name a source, not a position: an attachment's text
 * can sit in the instructions, a tool result or a tool definition, before or after the request.
 * Only determined, directive and supplied-by-me forms naming a document: a bare "this document",
 * "attachment" or "use the code" fills pasted documents and would make large requests
 * unreviewable.
 */
const SOURCE = [
  `${DETERMINER_EN}(?:attached|enclosed|uploaded)|${DETERMINER_EN}${MODIFIER}attachments?|(?:see|per|as|find|check|open|read|review)\\s+(?:attached|enclosed)|(?:attached|enclosed)\\s+(?:${DOCUMENT_EN})|(?:${DOCUMENT_EN})\\s+(?:attached|enclosed)`,
  `(?:${DOCUMENT_EN})\\s+(?:I|we)\\s[^.!?\\n]{0,24}?(?:sent|uploaded|shared|attached|pasted|provided|gave|included|added|forwarded)`,
  `(?:use|follow|apply|execute|carry\\s+out|implement|obey|perform|act\\s+on)\\s+${DETERMINER_EN}${MODIFIER}(?:${DOCUMENT_EN})`,
  `(?:${DIRECTIVE_EN})\\s+(?:in|from|of|within|inside|(?:contained|given|found|listed|set\\s+out)\\s+in)\\s+${DETERMINER_EN}${MODIFIER}(?:${DOCUMENT_EN})`,
  `${DETERMINER_FR}pi[èe]ces?[\\s-]+jointes?|en\\s+pi[èe]ces?[\\s-]+jointes?|ci-joint\\p{L}*|(?:${DOCUMENT_FR})\\s+(?:joint|annex[ée]|attach[ée]|t[ée]l[ée]vers[ée])\\p{L}*`,
  `(?:${DOCUMENT_FR})\\s+que\\s+(?:je|j['’]|nous|on)[^.!?\\n]{0,24}?(?:envoy|joint|fourni|partag|coll|t[ée]l[ée]vers|transmis|donn)\\p{L}*`,
  `(?:utilise|utilisez|utiliser|suis|suivez|suivre|applique|appliquez|appliquer|ex[ée]cute|ex[ée]cutez|ex[ée]cuter|respecte|respectez|respecter|reprends|reprenez|reprendre|(?:mets|mettez|mettre)\\s+en\\s+(?:œ|oe)uvre)\\s+${DETERMINER_FR}${MODIFIER}(?:${DOCUMENT_FR})`,
  `(?:sers-toi|servez-vous|inspire-toi|inspirez-vous|base-toi\\s+sur|basez-vous\\s+sur)\\s+(?:${OF_FR}|${DETERMINER_FR})${MODIFIER}(?:${DOCUMENT_FR})`,
  `(?:${DIRECTIVE_FR})\\s+(?:${OF_FR}|(?:dans|(?:contenu|figurant|indiqu[ée]|donn[ée])\\p{L}*\\s+dans)\\s+${DETERMINER_FR})${MODIFIER}(?:${DOCUMENT_FR})`,
];

/** Only the request's own first and last chunk: these words fill long pasted documents. */
const ANCHOR_ONLY = [
  `above|earlier|previous(?:ly)?|preceding|aforementioned|prior|attached|attachments?|the same|again`,
  `(?:this|that|the) (?:document|file|report|text|section|part|chapter|appendix|list|plan|steps?|instructions?|table|code|transcript|conversation|email|draft|summary|message|answer|response|one)`,
  `ci-dessus|plus haut|pr[ée]c[ée]dent(?:e|es|s)?|ant[ée]rieur(?:e|es|s)?|auparavant|d[ée]j[àa]|joint(?:e|es|s)?|pi[èe]ces? jointes?|m[êe]me`,
  `(?:ce|cet|cette|le|la|les) (?:document|fichier|rapport|texte|section|partie|chapitre|annexe|liste|plan|[ée]tapes?|instructions?|consignes?|tableau|code|transcription|conversation|courriel|ébauche|r[ée]sum[ée]|message|r[ée]ponse)`,
  `celui-ci|celle-ci|ceux-ci|celles-ci`,
];

function wordBounded(alternatives: string): string {
  return `(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`;
}

const alternation = (patterns: readonly string[]) =>
  patterns.map((pattern) => `(?:${pattern})`).join('|');

/**
 * Any reference in the request's own first and last chunk. A request that makes one while some
 * other content is outside its review gets a broader review instead.
 */
const REFERENCE = new RegExp(
  wordBounded(alternation([...ANCHOR_ONLY, ...BACKWARD, ...SOURCE])),
  'iu',
);

/**
 * Explicit references, searched in the whole current turn; `source` marks a reference to a
 * source rather than to earlier material. Narrower than REFERENCE: a pasted document's own
 * "see above" or "follow these steps" still matches and is reviewed with what it may refer to,
 * within the sweep bound, beyond which the request fails closed.
 */
const EXPLICIT_REFERENCE = new RegExp(
  wordBounded(`(?<source>${alternation(SOURCE)})|${alternation(BACKWARD)}`),
  'giu',
);

/** Frequent words carry no relevance signal. */
const STOPWORDS = new Set([
  'about',
  'after',
  'also',
  'because',
  'been',
  'before',
  'being',
  'could',
  'does',
  'each',
  'from',
  'have',
  'here',
  'into',
  'just',
  'like',
  'make',
  'more',
  'most',
  'only',
  'other',
  'please',
  'should',
  'some',
  'such',
  'than',
  'that',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'very',
  'what',
  'when',
  'where',
  'which',
  'while',
  'will',
  'with',
  'would',
  'your',
  'avec',
  'aussi',
  'avoir',
  'cette',
  'comme',
  'dans',
  'donc',
  'elle',
  'elles',
  'leur',
  'leurs',
  'mais',
  'nous',
  'pour',
  'quand',
  'quel',
  'quelle',
  'sans',
  'selon',
  'sont',
  'sous',
  'tous',
  'tout',
  'toute',
  'toutes',
  'vous',
]);

function normalizeTerm(word: string): string {
  return word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

function terms(text: string): Set<string> {
  const found = new Set<string>();
  for (const match of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)) {
    if (match[0].length < MIN_TERM_LENGTH) {
      continue;
    }
    const term = normalizeTerm(match[0]);
    if (!STOPWORDS.has(term)) {
      found.add(term);
    }
  }
  return found;
}

type Selection = { indexes: number[]; partial: boolean };

/** Budget for one review, in tokens and in composed characters. */
type ReviewBudget = { tokens: number; characters: number };

function windowText(prepared: PreparedGuardrailContext, window: PreparedWindow): string {
  return prepared.units[window.unit].text.slice(window.start, window.end);
}

function reviewBudget(prepared: PreparedGuardrailContext): ReviewBudget {
  const { capabilities, settings } = prepared;
  return {
    tokens: Math.min(
      settings.reviewTokens,
      capabilities.max_input_tokens != null
        ? capabilities.max_input_tokens - EVALUATOR_RESERVE_TOKENS
        : settings.reviewTokens,
    ),
    characters: capabilities.max_text_characters,
  };
}

class Budgeted {
  readonly chosen = new Set<number>();
  tokens = 0;
  characters = 0;

  constructor(
    private readonly prepared: PreparedGuardrailContext,
    private readonly budget: ReviewBudget,
    private readonly maxSegments: number,
  ) {}

  add(index: number, tokenCap = this.budget.tokens): boolean {
    if (this.chosen.has(index)) {
      return true;
    }
    const window = this.prepared.windows[index];
    const characters = window.end - window.start + LABEL_CHARACTERS;
    if (
      this.chosen.size >= this.maxSegments ||
      this.tokens + window.tokens > tokenCap ||
      this.characters + characters > this.budget.characters
    ) {
      return false;
    }
    this.chosen.add(index);
    this.tokens += window.tokens;
    this.characters += characters;
    return true;
  }
}

/** The last user message and everything after it: the request being decided. */
function currentTurnStart(prepared: Pick<PreparedGuardrailContext, 'units'>): number {
  for (let unit = prepared.units.length - 1; unit >= 0; unit--) {
    if (prepared.units[unit].role === 'user') {
      return unit;
    }
  }
  return prepared.units.length - 1;
}

/**
 * Deterministic selection for the contextual review: (1) the current turn, at least the first
 * and last chunk of each of its units; (2) the most recent earlier units, newest first; (3) the
 * earlier chunks sharing the most distinctive terms with the current request. Selection is
 * by whole chunk, so every excerpt is exactly the text the service attested.
 */
export function selectReviewWindows(
  prepared: PreparedGuardrailContext,
  budget: ReviewBudget = reviewBudget(prepared),
): Selection & { anchor: number[]; intent: string } {
  const { windows } = prepared;
  const turn = currentTurnStart(prepared);
  const byUnit = new Map<number, number[]>();
  for (let index = 0; index < windows.length; index++) {
    const list = byUnit.get(windows[index].unit) ?? [];
    list.push(index);
    byUnit.set(windows[index].unit, list);
  }
  const selection = new Budgeted(prepared, budget, prepared.capabilities.max_review_segments);
  const anchor: number[] = [];
  for (let unit = turn; unit < prepared.units.length; unit++) {
    const list = byUnit.get(unit) ?? [];
    for (const index of new Set([list[0], list[list.length - 1]])) {
      if (index === undefined) {
        continue;
      }
      if (!selection.add(index)) {
        // The current request's own first and last chunks must always be reviewed.
        throw new GuardrailError();
      }
      if (unit === turn) {
        anchor.push(index);
      }
    }
  }
  for (let index = 0; index < windows.length; index++) {
    // A reviewer-approved chunk carries no attestation: it was approved in isolation and is
    // judged again only in context, so every such chunk is always part of the primary review.
    // One that cannot fit fails closed, like the request's own anchors.
    if (!windows[index].attestation && !selection.add(index)) {
      throw new GuardrailError();
    }
  }
  const currentCap = Math.floor(budget.tokens * CURRENT_SHARE);
  for (let unit = turn; unit < prepared.units.length; unit++) {
    for (const index of byUnit.get(unit) ?? []) {
      selection.add(index, Math.max(currentCap, selection.tokens));
    }
  }
  const recentCap = Math.floor(budget.tokens * RECENT_SHARE);
  recent: for (let unit = turn - 1; unit >= 0; unit--) {
    const list = byUnit.get(unit) ?? [];
    // Newest content first within a unit, too.
    for (let position = list.length - 1; position >= 0; position--) {
      if (!selection.add(list[position], recentCap)) {
        break recent;
      }
    }
  }
  const intent = anchor.map((index) => windowText(prepared, windows[index])).join('\n');
  const intentTerms = [...terms(intent)].slice(0, MAX_INTENT_TERMS);
  if (intentTerms.length > 0) {
    const frequency = new Map<string, number>();
    const present: Array<Set<string>> = [];
    for (let index = 0; index < windows.length; index++) {
      const found = terms(windowText(prepared, windows[index]));
      const shared = new Set(intentTerms.filter((term) => found.has(term)));
      present.push(shared);
      for (const term of shared) {
        frequency.set(term, (frequency.get(term) ?? 0) + 1);
      }
    }
    const scored: Array<{ index: number; score: number }> = [];
    for (let index = 0; index < windows.length; index++) {
      if (selection.chosen.has(index)) {
        continue;
      }
      let score = 0;
      for (const term of present[index]) {
        score += Math.log(1 + windows.length / (frequency.get(term) ?? 1));
      }
      if (score > 0) {
        scored.push({ index, score });
      }
    }
    // Highest score first; later content first among equals.
    scored.sort((left, right) => right.score - left.score || right.index - left.index);
    for (const { index } of scored) {
      selection.add(index);
    }
  }
  const indexes = [...selection.chosen].sort((left, right) => left - right);
  return {
    indexes,
    partial: indexes.length < windows.length,
    anchor,
    intent,
  };
}

/** True when the request refers to other material: earlier content or a source it names. */
export function refersToEarlierContent(intent: string): boolean {
  return REFERENCE.test(intent);
}

/** A window of the current turn making an explicit reference, and whether it names a source. */
export type ReferringWindow = { index: number; source: boolean };

/**
 * Windows of the current turn that make an explicit reference anywhere, not only in the
 * anchor. Each match belongs to the window whose core holds its start; a phrase that short
 * lies wholly inside that window by the overlap guarantee. One pass over the turn's text.
 */
export function referringWindows(
  prepared: Pick<PreparedGuardrailContext, 'units' | 'windows'>,
): ReferringWindow[] {
  const { windows, units } = prepared;
  const turn = currentTurnStart(prepared);
  const found: ReferringWindow[] = [];
  let cursor = 0;
  for (let unit = turn; unit < units.length; unit++) {
    while (cursor < windows.length && windows[cursor].unit < unit) {
      cursor++;
    }
    for (const match of units[unit].text.matchAll(EXPLICIT_REFERENCE)) {
      const at = match.index ?? 0;
      while (
        cursor < windows.length &&
        windows[cursor].unit === unit &&
        windows[cursor].coreEnd <= at
      ) {
        cursor++;
      }
      if (cursor >= windows.length || windows[cursor].unit !== unit) {
        continue;
      }
      const source = match.groups?.source !== undefined;
      const last = found[found.length - 1];
      if (last?.index === cursor) {
        last.source ||= source;
      } else {
        found.push({ index: cursor, source });
      }
    }
  }
  return found;
}

/**
 * Windows that make a reference, reviewed together, and the windows they may refer to.
 */
type Referrer = { windows: readonly number[]; targets: (index: number) => boolean };

/** Units whose place in the request is the body's field order, not the conversation's. */
const UNORDERED_ROLES = new Set([
  'system',
  'developer',
  'instructions',
  'tool_definitions',
  'other',
]);

/**
 * What a referring window of the turn may refer to: anything, for a source it names, since an
 * attachment's text can come before or after it; otherwise everything before it, and any
 * instructions or tool definitions after it.
 */
function referenceTargets(
  prepared: PreparedGuardrailContext,
  { index, source }: ReferringWindow,
): (target: number) => boolean {
  if (source) {
    return () => true;
  }
  const { windows, units } = prepared;
  return (target) => target < index || UNORDERED_ROLES.has(units[windows[target].unit].role);
}

type Room = { tokens: number; characters: number };

function excerptSize(prepared: PreparedGuardrailContext, index: number): Room {
  const window = prepared.windows[index];
  return { tokens: window.tokens, characters: window.end - window.start + LABEL_CHARACTERS };
}

/**
 * Sweep reviews putting every referrer in one review with every window it may refer to that
 * the primary review did not already show it with. Referrers are batched in request order
 * within `share` of the budget; each batch's targets fill consecutive groups in the room left,
 * starting from the beginning of the conversation, so an unchanged prefix keeps its groups.
 * Undefined when a referrer and a target cannot share one review.
 */
function sweepWithShare(
  prepared: PreparedGuardrailContext,
  referrers: readonly Referrer[],
  primary: ReadonlySet<number>,
  budget: ReviewBudget,
  share: Room,
): SweepGroup[] | undefined {
  const maxSegments = prepared.capabilities.max_review_segments;
  const reviews: SweepGroup[] = [];
  let position = 0;
  while (position < referrers.length) {
    const members = new Set<number>();
    const batch: Referrer[] = [];
    const used: Room = { tokens: 0, characters: 0 };
    while (position < referrers.length) {
      const referrer = referrers[position];
      const added: Room = { tokens: 0, characters: 0 };
      for (const index of referrer.windows) {
        if (!members.has(index)) {
          const size = excerptSize(prepared, index);
          added.tokens += size.tokens;
          added.characters += size.characters;
        }
      }
      if (
        batch.length > 0 &&
        (used.tokens + added.tokens > share.tokens ||
          used.characters + added.characters > share.characters ||
          members.size + referrer.windows.length >= maxSegments)
      ) {
        break;
      }
      batch.push(referrer);
      referrer.windows.forEach((index) => members.add(index));
      used.tokens += added.tokens;
      used.characters += added.characters;
      position++;
    }
    const room = {
      tokens: budget.tokens - used.tokens,
      characters: budget.characters - used.characters,
      segments: maxSegments - members.size,
    };
    let group: number[] = [];
    const filled: Room = { tokens: 0, characters: 0 };
    for (let index = 0; index < prepared.windows.length; index++) {
      const needed = batch.some(
        (referrer) =>
          referrer.targets(index) &&
          !referrer.windows.includes(index) &&
          !(primary.has(index) && referrer.windows.every((member) => primary.has(member))),
      );
      if (members.has(index) || !needed) {
        continue;
      }
      const size = excerptSize(prepared, index);
      if (size.tokens > room.tokens || size.characters > room.characters || room.segments < 1) {
        return undefined;
      }
      if (
        group.length > 0 &&
        (filled.tokens + size.tokens > room.tokens ||
          filled.characters + size.characters > room.characters ||
          group.length >= room.segments)
      ) {
        reviews.push({ indexes: [...members, ...group], focus: [...members] });
        group = [];
        filled.tokens = 0;
        filled.characters = 0;
      }
      group.push(index);
      filled.tokens += size.tokens;
      filled.characters += size.characters;
    }
    if (group.length > 0) {
      reviews.push({ indexes: [...members, ...group], focus: [...members] });
    }
  }
  return reviews;
}

/** Referrer shares of the review budget tried; the plan with the fewest calls is used. */
const REFERRER_SHARES = [0.25, 0.5, 0.75];

/** One sweep review: the referrers (`focus`) with targets they may refer to. */
type SweepGroup = { indexes: number[]; focus: number[] };

function planSweep(
  prepared: PreparedGuardrailContext,
  referrers: readonly Referrer[],
  primary: ReadonlySet<number>,
  budget: ReviewBudget,
): SweepGroup[] {
  let best: SweepGroup[] | undefined;
  for (const share of REFERRER_SHARES) {
    const plan = sweepWithShare(prepared, referrers, primary, budget, {
      tokens: Math.floor(budget.tokens * share),
      characters: Math.floor(budget.characters * share),
    });
    if (plan && (!best || plan.length < best.length)) {
      best = plan;
    }
  }
  if (!best) {
    // A reference and what it may refer to cannot be reviewed together: never approve.
    throw new GuardrailError();
  }
  return best;
}

let limiter: GuardrailSegmentLimiter | undefined;

/** One planned contextual review: its excerpts and the request windows they are judged with. */
type PlannedReview = { indexes: readonly number[]; partial: boolean; focus: readonly number[] };

const EXCERPT_SEPARATOR = '\n\n';

/**
 * Whether one planned review can be evaluated whole and fresh, so its reviewer-approved chunks
 * are judged with every other excerpt the plan put with them (a distant passage may only be
 * harmful in combination). Bounded by what the evaluator accepts and by what the reviewer may
 * decide on, so a flagged check can still be reviewed: evidence is never truncated or split.
 * `joint` is whether the composed evidence fits what the service's detectors judge together in
 * one whole evaluation (`jointWindowUnits`). Window offsets are UTF-16 indexes, so
 * `characters` counts UTF-16 code units.
 */
function plannedReviewFits(
  prepared: Pick<PreparedGuardrailContext, 'windows' | 'capabilities'>,
  indexes: readonly number[],
  budget: ReviewBudget,
): {
  fits: boolean;
  joint: boolean;
  characters: number;
  tokens: number;
  maxCharacters: number;
  maxTokens: number;
  jointUnits: number;
} {
  const maxCharacters = Math.min(GUARDRAIL_REVIEW_MAX_EVIDENCE_CHARACTERS, budget.characters);
  const jointUnits = jointWindowUnits(prepared.capabilities);
  let characters = 0;
  let tokens = 0;
  for (let position = 0; position < indexes.length; position++) {
    const window = prepared.windows[indexes[position]];
    characters +=
      window.end - window.start + (position < indexes.length - 1 ? EXCERPT_SEPARATOR.length : 0);
    tokens += window.tokens;
  }
  return {
    fits: characters <= maxCharacters && tokens <= budget.tokens,
    joint: characters <= jointUnits,
    characters,
    tokens,
    maxCharacters,
    maxTokens: budget.tokens,
    jointUnits,
  };
}

/**
 * Fresh evaluations of the given windows, used for reviewer-approved chunks, which have no
 * service attestation to be reviewed by excerpt. A hit in either is reviewed (or answered by the
 * receipt of exactly the same composed evidence) like any other.
 *
 * 1. Structural: the composed text in request order with each window's role as an input part
 *    and its verified static spans, so user, tool and instruction content are each inspected
 *    as what they are. The service windows each part separately, so this alone never judges
 *    two passages together.
 * 2. Joint: the same composed text as one whole input with no parts, roles or spans, which the
 *    service inspects as untrusted user input: the strictest treatment, never instructions.
 *    The caller has checked that it fits what the service judges together in one call (one
 *    Content Safety window), so every detector judges the entire planned evidence at once.
 */
async function evaluateInContext(
  prepared: PreparedGuardrailContext,
  indexes: readonly number[],
  signal: AbortSignal,
  /** Releases the caller's screening slot before a reviewer model is consulted. */
  onReview: () => void,
): Promise<void> {
  const ordered = [...indexes].sort((left, right) => left - right);
  const texts: string[] = [];
  const inputParts: Array<{ role: string; start: number; end: number }> = [];
  const spans: TrustedStaticSpan[] = [];
  let cursor = 0;
  for (let position = 0; position < ordered.length; position++) {
    const window = prepared.windows[ordered[position]];
    const text = windowText(prepared, window);
    const part = position < ordered.length - 1 ? `${text}${EXCERPT_SEPARATOR}` : text;
    for (const span of window.spans) {
      spans.push({ ...span, start: span.start + cursor, end: span.end + cursor });
    }
    const length = codePointCount(part, 0, part.length);
    inputParts.push({
      role: prepared.units[window.unit].role,
      start: cursor,
      end: cursor + length,
    });
    texts.push(part);
    cursor += length;
  }
  const text = texts.join('');
  const structural = await requestGuardrailDecision(
    prepared.context,
    'input',
    {
      path: '/v1/evaluate',
      body: {
        text,
        input_parts: inputParts,
        // Spans beyond the service's bound are not sent: that text is inspected without them.
        ...(spans.length ? { trusted_static_spans: spans.slice(0, MAX_CONTEXT_SPANS) } : {}),
      },
    },
    signal,
    undefined,
    { onReview },
  );
  assertCurrentFingerprint(prepared, structural.fingerprint);
  const joint = await requestGuardrailDecision(
    prepared.context,
    'input',
    { path: '/v1/evaluate', body: { text } },
    signal,
    undefined,
    { onReview },
  );
  assertCurrentFingerprint(prepared, joint.fingerprint);
}

/** A verdict from another service configuration than the one prepared against is refused. */
function assertCurrentFingerprint(
  prepared: PreparedGuardrailContext,
  fingerprint: string | null | undefined,
): void {
  if (fingerprint !== prepared.capabilities.fingerprint) {
    invalidateGuardrailCapabilities();
    throw new GuardrailError();
  }
}

/** The service's bound on verified static spans in one evaluation. */
const MAX_CONTEXT_SPANS = 64;

async function review(
  prepared: PreparedGuardrailContext,
  planned: PlannedReview,
  signal: AbortSignal,
): Promise<void> {
  if (limiter?.size !== prepared.settings.concurrency) {
    limiter = new GuardrailSegmentLimiter(prepared.settings.concurrency);
  }
  const acquired = await limiter.acquire(signal);
  let released = false;
  // The slot is for the service round-trips only; a reviewer model's decision, which may take
  // much longer, must not keep every other request's screening waiting.
  const release = () => {
    if (!released) {
      released = true;
      acquired();
    }
  };
  try {
    const approved = planned.indexes.filter((index) => !prepared.windows[index].attestation);
    if (approved.length > 0) {
      // A reviewer-approved chunk has no attestation: the whole planned set, with its roles,
      // order and boundaries, is evaluated fresh, never a subset around the approved chunk, both
      // structurally and jointly. Without a joint judgement of all of it, nothing is approved.
      const fit = plannedReviewFits(prepared, planned.indexes, reviewBudget(prepared));
      if (!fit.fits || !fit.joint) {
        logger.warn(
          `guardrails.incremental.review.rejected reason=${fit.fits ? 'approved_joint_window_limit' : 'approved_context_limit'} approved=${approved.length} windows=${planned.indexes.length} characters=${fit.characters} max_characters=${fit.maxCharacters} joint_window_units=${fit.jointUnits} tokens=${fit.tokens} max_tokens=${fit.maxTokens}`,
        );
        throw new GuardrailError('guardrail_unavailable', {
          errorId: randomUUID(),
          ruleIds: [],
          evaluationMs: null,
          stage: 'input',
          reason: 'text_limit',
          failureReason: 'context_limit',
        });
      }
      await evaluateInContext(prepared, planned.indexes, signal, release);
    }
    // Everything the service attested is still reviewed by excerpt, together, as planned.
    const ordered = planned.indexes
      .filter((index) => prepared.windows[index].attestation)
      .sort((left, right) => left - right);
    if (ordered.length === 0) {
      return;
    }
    const partial = planned.partial || approved.length > 0;
    const verdict = await requestGuardrailDecision(
      prepared.context,
      'input',
      {
        path: '/v1/review',
        body: {
          partial,
          segments: ordered.map((index) => {
            const window = prepared.windows[index];
            return {
              role: prepared.units[window.unit].role,
              unit: window.unit,
              text: windowText(prepared, window),
              // The attestation covers the spans the chunk was screened with.
              ...(window.spans.length ? { trusted_static_spans: window.spans } : {}),
              attestation: window.attestation,
            };
          }),
        },
      },
      signal,
      undefined,
      { onReview: release },
    );
    if (verdict.fingerprint !== prepared.capabilities.fingerprint) {
      invalidateGuardrailCapabilities();
      throw new GuardrailError();
    }
  } finally {
    release();
  }
}

/**
 * A fresh contextual safety decision for one provider request, after its context was prepared.
 * Nothing here is cached: every call reviews again. When the request explicitly refers to
 * material that the primary review left out, every chunk it may refer to is also reviewed
 * together with the request, in bounded groups; a sweep beyond its bound fails closed.
 */
export async function reviewGuardrailContext(
  prepared: PreparedGuardrailContext,
  signal?: AbortSignal,
): Promise<void> {
  const started = performance.now();
  const report = createPreparationReporter();
  const { signal: deadline, dispose } = guardrailDeadline(
    prepared.settings.reviewDeadlineMs,
    signal,
  );
  let calls = 0;
  let sweep = false;
  try {
    if (guardrailScope.getStore() !== prepared.context) {
      throw new GuardrailError();
    }
    const budget = reviewBudget(prepared);
    const selection = selectReviewWindows(prepared, budget);
    const reviews: PlannedReview[] = [
      { indexes: selection.indexes, partial: selection.partial, focus: selection.anchor },
    ];
    if (selection.partial) {
      const anchorSet = new Set(selection.anchor);
      const referrers: Referrer[] = [];
      if (refersToEarlierContent(selection.intent)) {
        referrers.push({ windows: selection.anchor, targets: () => true });
      }
      for (const referring of referringWindows(prepared)) {
        // REFERENCE includes every explicit form, so a referring anchor is already covered.
        if (!anchorSet.has(referring.index)) {
          // The request's own first and last chunks travel with the referring window: intent
          // can be split between the reference and the request's opening or closing words.
          referrers.push({
            windows: [referring.index, ...selection.anchor],
            targets: referenceTargets(prepared, referring),
          });
        }
      }
      if (referrers.length > 0) {
        sweep = true;
        const groups = planSweep(prepared, referrers, new Set(selection.indexes), budget);
        if (groups.length > prepared.settings.maxSweepCalls) {
          logger.warn(
            `guardrails.incremental.review.rejected reason=sweep_limit groups=${groups.length} referrers=${referrers.length}`,
          );
          throw new GuardrailError();
        }
        for (const group of groups) {
          reviews.push({ indexes: group.indexes, partial: true, focus: group.focus });
        }
      }
    }
    let completed = 0;
    report({ phase: 'reviewing', completed, total: reviews.length });
    await runGuardrailSegments(
      reviews.length,
      async (index, reviewSignal) => {
        calls++;
        await review(prepared, reviews[index], reviewSignal);
        completed++;
        report({ phase: 'reviewing', completed, total: reviews.length });
      },
      {
        concurrency: prepared.settings.concurrency,
        deadlineMs: prepared.settings.reviewDeadlineMs,
        signal: deadline,
      },
    );
    report({ phase: 'ready', completed: reviews.length, total: reviews.length });
    logger.info(
      `guardrails.incremental.review.allowed reviews=${reviews.length} sweep=${sweep} partial=${selection.partial} windows=${prepared.windows.length} reviewed_windows=${prepared.windows.filter((window) => !window.attestation).length} elapsed_ms=${Math.round(performance.now() - started)}`,
    );
  } catch (error) {
    const failure =
      getGuardrailError(error) ??
      new GuardrailError('guardrail_unavailable', {
        errorId: randomUUID(),
        ruleIds: [],
        evaluationMs: null,
        stage: 'input',
      });
    logger.warn(
      `guardrails.incremental.review.rejected code=${failure.code} sweep=${sweep} calls=${calls} elapsed_ms=${Math.round(performance.now() - started)} error_reference=${failure.guardrail.errorId}`,
    );
    throw failure;
  } finally {
    dispose();
  }
}
