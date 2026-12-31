// The text each visit is measured against: the fullest copy of the article
// that any visit received.
import { articleInData, readPage, runs, runSet, share, tokens, wordCount, type PageFacts } from './text.ts';
import type { Condition, Visit } from './types.ts';

/** `declared` is the length in words that the page's metadata gives. */
export type Reference = { paras: string[]; words: number; from: string | null; declared: number | null };

/** Where a copy of the text can come from, the cleanest first. */
const SOURCES = ['document', 'metadata', 'data', 'page'] as const;
type Source = typeof SOURCES[number];

export type Read = { visit: Visit; raw: PageFacts; rendered: PageFacts; data: string[]; /** The clues `data` was found with. */ clues: string };

const facts = new WeakMap<Visit, Read>();
export function read(visit: Visit): Read {
  let r = facts.get(visit);
  if (!r) {
    const raw = readPage(visit.documentHtml), rendered = readPage(visit.renderedHtml);
    r = { visit, raw, rendered, data: [], clues: '' };
    facts.set(visit, r);
  }
  return r;
}

/** isAccessibleForFree or its equivalents; null when nothing is declared. */
export const declaredFree = (r: Read): boolean | null => r.raw.free ?? r.rendered.free;

/** Far shorter than the length declared, so there is more somewhere. */
export const isShort = ({ words, declared }: Reference) => declared !== null && declared > words * 1.5 + 50;
/** No teaser is this long, so with no declared length this much visible text is the article. */
const LONG = 500;
/**
 * Whether the reference is known to be the whole article, by its length alone.
 * Publications often declare more words than an article has, so one declared as
 * free may fall further short.
 */
export const isWhole = (ref: Reference, free = false) => ref.declared === null ? ref.words >= LONG : free ? !isShort(ref) : ref.words >= ref.declared * 0.85;
export const isLong = (ref: Reference) => ref.words >= LONG;

/** Paragraphs repeated across different articles are furniture, not article text. */
export function furniture(reads: Read[]): Set<string> {
  const where = new Map<string, Set<string>>();
  for (const r of reads) for (const p of [...r.raw.article, ...r.rendered.article, ...(r.visit.capture?.blocks ?? []).map(b => b.text)]) {
    const k = tokens(p).join(' ');
    (where.get(k) ?? where.set(k, new Set()).get(k)!).add(r.visit.url);
  }
  return new Set([...where].filter(([, urls]) => urls.size > 1).map(([k]) => k));
}

export function referenceFor(reads: Read[], common: Set<string>): Reference {
  const clean = (ps: string[]) => ps.filter(p => !common.has(tokens(p).join(' ')));
  // A teaser can be too short to be recognised as an article, so the first
  // long paragraphs on screen that no other page repeats count as clues too.
  const shown = (r: Read) => clean((r.visit.capture?.blocks ?? []).filter(b => tokens(b.text).length >= 15).sort((a, b) => a.y - b.y).map(b => b.text)).slice(0, 2);
  const anchors = new Set(reads.flatMap(r => [...shown(r), ...clean(r.raw.article).slice(0, 4), ...clean(r.rendered.article).slice(0, 4), r.raw.description]).flatMap(runs));
  const clues = [...anchors].join('|');
  const declared = Math.max(0, ...reads.map(r => r.raw.declaredWords ?? r.rendered.declaredWords ?? 0)) || null;
  type Copy = { paras: string[]; source: Source; condition: Condition; words: number };
  const all: Copy[] = [];
  const add = (source: Source, condition: Condition, ps: string[]) => { const paras = clean(ps), words = wordCount(paras); if (words) all.push({ paras, source, condition, words }); };
  for (const r of reads) {
    const c = r.visit.condition;
    // Later visits bring more clues, and the answer must not depend on when it was first asked.
    if (r.clues !== clues) {
      r.clues = clues;
      const found = [...r.visit.data.map(d => { try { return JSON.parse(d.text); } catch { return null; } }), ...r.raw.embedded].map(j => articleInData(j, anchors));
      r.data = found.sort((a, b) => wordCount(b) - wordCount(a))[0] ?? [];
    }
    add('document', c, r.raw.article);
    add('page', c, r.rendered.article);
    add('metadata', c, r.raw.body.length ? r.raw.body : r.rendered.body);
    add('data', c, r.data);
  }
  if (!all.length) return { paras: [], words: 0, from: null, declared };
  const longest = Math.max(...all.map(c => c.words));
  // Prefer a copy whose length matches the declared one. Then prefer sources
  // that hold only the article over a rendered page, which may hold more.
  const matching = declared ? all.filter(c => c.words > declared * 0.75 && c.words < declared * 1.3) : [];
  const pool = matching.length ? matching : all.filter(c => c.words >= longest * 0.7);
  const rank = (c: Copy) => SOURCES.indexOf(c.source);
  const best = (copies: Copy[]) => copies.sort((a, b) => rank(a) - rank(b) || b.words - a.words)[0];
  let pick = best(pool);
  // Some Publications declare the length of the teaser. A far longer copy that
  // holds all of it, from a source with nothing but the article, is the whole text,
  // if anything suggests a teaser. Otherwise it may hold captions too.
  const longer = all.filter(c => c.source !== 'page' && isShort({ ...pick, from: null, declared: c.words }) && share(pick.paras, runSet(c.paras)) >= 0.9);
  const asked = reads.some(r => r.visit.capture?.prompts.length || declaredFree(r) === false);
  if (matching.length && longer.length && asked) pick = longer.sort((a, b) => b.words - a.words)[0];
  return { paras: pick.paras, words: pick.words, from: `${pick.source} (${pick.condition})`, declared };
}
