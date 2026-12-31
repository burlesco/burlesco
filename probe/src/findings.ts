// What the analysis concludes, from one visit up to a whole Publication.
import type { Asks, Concealment, Condition, Genre, HiddenState, Moment, Prompt, ReleaseName, Verdict } from './types.ts';

/** Why a visit counts as blocked. */
export type Cause =
  | 'withheld' // text of the article was missing or concealed
  | 'teaser' // declared as paid, and only a few words arrived, with a prompt after them
  | 'short'; // the text is much shorter than the length the page declares

/** What made a visit unusable. */
export type Problem = 'error' | 'http' | 'bot-wall' | 'homepage' | 'empty' | 'consent-wall' | 'not-article'
  | 'refused' // HTTP 401 or 402
  | 'elsewhere' // sent to another page, on another host
  | 'unexplained'; // text missing, with nothing asking for payment

export type VisitFinding = {
  /** The Genre whose candidates this visit was made for. One reader opens those in a row, whatever Genre each turns out to be. */
  candidateGenre: Genre;
  id: string; condition: Condition; position: number; order: number;
  /** `unclear`: all the known text was there, but a prompt followed it and nothing says whether there is more. */
  outcome: 'readable' | 'blocked' | 'unclear' | 'unusable';
  cause: Cause | null; reason: string;
  problem: Problem | null;
  /** Shares of the reference text, 0 to 1. */
  readable: number; inDocument: number; inData: number;
  /** In the HTML the server sent, whether as page text or as metadata. */
  inHtml: number;
  states: Partial<Record<HiddenState | 'absent', number>>;
  prompt: Prompt | null; moment: Moment | null; delayMs: number | null; scrollLocked: boolean;
};

export type ArticleFinding = {
  url: string; title: string; genre: Genre; verdict: Verdict; why: string[];
  blockedWhen: 'always' | 'after-allowance' | 'varies' | 'never' | null;
  referenceWords: number; referenceFrom: string | null; declaredFree: boolean | null;
  concealment: Concealment | null; concealedBy: string[]; moment: Moment | null; delayMs: number | null;
  releases: { name: ReleaseName; works: boolean }[]; asks: Asks | null; promptText: string | null;
  vendors: string[];
  /** The host the article now lives on, when that isn't the one asked for. */
  movedTo: string | null;
  /** Blocked for good after being readable, even in new sessions. */
  serverCounts: boolean; needsReleases: boolean;
  /** Is the text known to be the whole article, by its length or by a free declaration? */
  knownWhole: boolean;
  /** Hard, judging only by how short the text is: next to its declared length, or on an article declared as paid, but not both. */
  inferred: boolean;
  visits: VisitFinding[];
};

/** Is there a Paywall? */
export type Answer = 'yes' | 'no' | 'unknown';
export type Confidence = 'high' | 'medium' | 'low';

export type GenreFinding = {
  genre: Genre; articles: number; mix: Record<Verdict, number>;
  paywall: Answer; kind: 'soft' | 'hard' | 'mixed' | null;
  triggers: { kind: 'every-article' | 'selected-articles' | 'allowance' | 'inconclusive'; detail: string }[];
  /** `free` is null when the size isn't known exactly; then it lies between `atLeast` and `atMost`, if that is known. */
  allowance: { free: number | null; atLeast: number; atMost: number | null; countedBy: 'browser' | 'server' | null };
  moments: Moment[]; concealments: string[]; releases: { name: ReleaseName; worked: number; tried: number }[];
  asks: Asks[]; promptText: string | null; confidence: Confidence; notes: string[];
};

export type PublicationFinding = { publication: string; paywall: Answer; movedTo: string[]; vendors: string[]; genres: GenreFinding[]; articles: ArticleFinding[] };

export const isReader = (v: { condition: Condition }) => v.condition === 'fresh' || v.condition === 'sequence';
/** Kept from the article itself. By one visit alone it may be a dead address as well as a Paywall. */
export const isTurnedAway = (v: VisitFinding) => v.problem === 'refused' || v.problem === 'elsewhere';
/** Share of the article under something drawn over the page. */
export const drawnOver = ({ states }: VisitFinding) => (states.covered ?? 0) + (states.locked ?? 0);
/** A new session, whether or not more articles followed in it. */
export const isFirstVisit = (v: { condition: Condition; position: number }) => v.condition === 'fresh' || (v.condition === 'sequence' && v.position === 1);
/** When a first-time reader last got through an article. */
export const lastFreeVisit = (articles: ArticleFinding[]) =>
  Math.max(0, ...articles.flatMap(a => a.visits.filter(v => isFirstVisit(v) && v.outcome === 'readable').map(v => v.order)));

/** When a reader last got through an article nobody had read before. */
const lastNewRead = (articles: ArticleFinding[]) =>
  Math.max(0, ...articles.map(a => a.visits.find(v => isReader(v) && v.outcome === 'readable')?.order ?? 0));
/** Whose count could be blocking this Genre: its own, or the whole Publication's when nothing in the Genre was ever readable. */
export const countedWith = (genre: Genre, all: ArticleFinding[]) => {
  const mine = all.filter(a => a.genre === genre);
  return lastNewRead(mine) ? mine : all;
};
/**
 * Were the blocks of a Genre met after the last new article that opened? Then a
 * count kept by the server explains them as well as the articles themselves do,
 * even if articles already counted still open. "Some" is enough to doubt that
 * every article is paid; "all", to doubt that any is.
 */
export function mayBeCounted(genre: Genre, all: ArticleFinding[], which: 'all' | 'some' = 'all'): boolean {
  const scope = countedWith(genre, all), last = lastNewRead(scope) || lastNewUnclear(scope);
  const blocked = all.filter(a => a.genre === genre && a.blockedWhen === 'always' && !isSpent(a));
  const after = blocked.filter(a => isAfter(a, last)).length;
  return after > 0 && (which === 'some' || after === blocked.length) && (last > 0 || scope.some(a => a.serverCounts || isSpent(a)));
}
/** Where nothing was surely read, an article that opened but may be only a teaser may still have counted. */
const lastNewUnclear = (articles: ArticleFinding[]) =>
  Math.max(0, ...articles.map(a => a.visits.filter(isReader).sort((x, y) => x.order - y.order).find(v => v.outcome !== 'unusable')).filter(v => v?.outcome === 'unclear').map(v => v!.order));
const isAfter = (a: ArticleFinding, order: number) => a.visits.every(v => v.outcome !== 'blocked' || v.order > order);
/** The prompt says the Allowance is used up, and no new article opened since. */
export const ranOut = (a: ArticleFinding, all: ArticleFinding[]) => isSpent(a) && isAfter(a, lastNewRead(all.filter(b => b.genre === a.genre)));

/** A prompt that says the Allowance is used up, e.g. "Você atingiu seu limite de matérias livres". */
const SPENT = new RegExp([
  String.raw`(?:atingiu|alcançou|chegou ao|esgotou|excedeu)\b.{0,30}\blimite|limite de .{0,30}\b(?:atingido|esgotado)`,
  String.raw`(?:reached|used up|exceeded) (?:your|the) .{0,30}(?:limit|free articles)|last (?:free|complimentary) article|\b(?:no|0)(?: more)?(?: free)? (?:articles|stories) (?:left|remaining)|(?:read|used) all (?:of )?(?:your|the) .{0,20}(?:articles|stories)`,
  String.raw`(?:alcanzado|agotado|superado) .{0,20}límite|le[íi]do tod[oa]s`,
  String.raw`j[áa] leu tod[oa]s|\b(?<n>[1-9]\d*) (?:de|of|out of) \k<n>\b.{0,20}(?:mat[ée]rias|artigos|not[íi]cias|art[íi]culos|articles|stories|free)`,
].join('|'), 'i');
/** Blocked for good by an Allowance used up before this visit: that says nothing about the article itself. */
export const isSpent = (a: ArticleFinding) => a.blockedWhen === 'always' && SPENT.test(a.visits.find(v => v.outcome === 'blocked')?.prompt?.text ?? '');

/** The size of an Allowance that was reached, in words, and who counts. */
export const sizeOf = ({ free, atLeast, atMost, countedBy }: GenreFinding['allowance']) =>
  (free !== null ? `${free} free` : atMost !== null ? `${atLeast} to ${atMost} free` : 'size unknown') + (countedBy ? `, counted by the ${countedBy}` : '');

/** The answer for a whole Publication, from the answer for each Genre. */
export const overall = (genres: GenreFinding[]): PublicationFinding['paywall'] =>
  genres.some(g => g.paywall === 'yes') ? 'yes' : genres.length && genres.every(g => g.paywall === 'no') ? 'no' : 'unknown';
