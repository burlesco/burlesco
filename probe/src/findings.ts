// What the analysis concludes, from one visit up to a whole Publication.
import type { Asks, BlockState, Concealment, Condition, Genre, Moment, Prompt, ReleaseName, Verdict } from './types.ts';

/** Why a visit counts as blocked. */
export type Cause =
  | 'withheld' // text of the article was missing or concealed
  | 'teaser' // declared as paid, and only a few words arrived, with a prompt after them
  | 'short'; // the text is much shorter than the length the page declares

export type VisitFinding = {
  id: string; condition: Condition; position: number; order: number;
  /** `unclear`: all the known text was there, but a prompt followed it and nothing says whether there is more. */
  outcome: 'readable' | 'blocked' | 'unclear' | 'unusable';
  cause: Cause | null; reason: string;
  /** Shares of the reference text, 0 to 1. */
  readable: number; inDocument: number; inData: number;
  states: Partial<Record<Exclude<BlockState, 'visible'> | 'absent', number>>;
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
  /** Hard, judging only by a declaration and a very short text. */
  inferred: boolean;
  visits: VisitFinding[];
};

export type Confidence = 'high' | 'medium' | 'low';

export type GenreFinding = {
  genre: Genre; articles: number; mix: Record<Verdict, number>;
  paywall: 'yes' | 'no' | 'unknown'; kind: 'soft' | 'hard' | 'mixed' | null;
  triggers: { kind: 'every-article' | 'selected-articles' | 'allowance'; detail: string }[];
  allowance: { free: number | null; atLeast: number; countedBy: 'browser' | 'server' | null };
  moments: Moment[]; concealments: string[]; releases: { name: ReleaseName; worked: number; tried: number }[];
  asks: Asks[]; promptText: string | null; confidence: Confidence; notes: string[];
};

export type PublicationFinding = { publication: string; paywall: 'yes' | 'no' | 'unknown'; movedTo: string[]; vendors: string[]; genres: GenreFinding[]; articles: ArticleFinding[] };

export const isReader = (v: { condition: Condition }) => v.condition === 'fresh' || v.condition === 'sequence';
/** A new session, whether or not more articles followed in it. */
export const isFirstVisit = (v: { condition: Condition; position: number }) => v.condition === 'fresh' || (v.condition === 'sequence' && v.position === 1);
/** When a first-time reader last got through an article. */
export const lastFreeVisit = (articles: ArticleFinding[]) =>
  Math.max(0, ...articles.flatMap(a => a.visits.filter(v => isFirstVisit(v) && v.outcome === 'readable').map(v => v.order)));

/** The answer for a whole Publication, from the answer for each Genre. */
export const overall = (genres: GenreFinding[]): PublicationFinding['paywall'] =>
  genres.some(g => g.paywall === 'yes') ? 'yes' : genres.length && genres.every(g => g.paywall === 'no') ? 'no' : 'unknown';
