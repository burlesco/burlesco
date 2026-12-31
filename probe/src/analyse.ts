// Turns evidence into findings. Pure: no browser, no network, no clock.
//
// Every judgement is a comparison between visits to the same article, against
// one reference text: the fullest copy of the article any visit received.
import { PAY, REGISTER } from './page.ts';
import { articleInData, readPage, runs, runSet, share, tokens, wordCount, type PageFacts } from './text.ts';
import { RELEASES, type Asks, type BlockState, type Concealment, type Condition, type Genre, type Moment, type Prompt, type Verdict, type Visit } from './types.ts';
import { vendorsOf } from './vendors.ts';

/** Readable means nearly all of the reference is in front of the reader. */
const READABLE = 0.85;
const DELIVERED = 0.8;
/** Below this many words, the fullest copy may be only a teaser. */
const BRIEF = 200;
/** A prompt that says the Allowance is used up, e.g. "Você atingiu seu limite de matérias livres". */
const SPENT = /(atingiu|alcançou|chegou ao|esgotou|excedeu)\b.{0,30}\blimite|limite de .{0,30}\b(atingido|esgotado)|(reached|used up|exceeded) (your|the) .{0,30}(limit|free articles)|(alcanzado|agotado|superado) .{0,20}límite/i;
/** The last part of the article, where a Paywall that withholds text always bites. */
const TAIL = 0.4;

const PROMPTED = 'text withheld and a prompt shown', WITHHELD = 'text withheld';
const TEASER = 'only a teaser arrived, followed by a prompt', SHORT = 'shorter than its declared length';
/** A new session, whether or not more articles followed in it. */
const isFirstVisit = (v: { condition: Condition; position: number }) => v.condition === 'fresh' || (v.condition === 'sequence' && v.position === 1);

export type VisitFinding = {
  id: string; condition: Condition; position: number; order: number;
  outcome: 'readable' | 'blocked' | 'unusable'; reason: string;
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
  releases: { name: string; works: boolean }[]; asks: Asks | null; promptText: string | null;
  vendors: string[];
  /** Blocked for good after being readable, even in new sessions. */
  serverCounts: boolean; needsReleases: boolean; visits: VisitFinding[];
};

export type GenreFinding = {
  genre: Genre; articles: number; mix: Record<Verdict, number>;
  paywall: 'yes' | 'no' | 'unknown'; kind: 'soft' | 'hard' | 'mixed' | null;
  triggers: { kind: 'every-article' | 'selected-articles' | 'allowance'; detail: string }[];
  allowance: { free: number | null; atLeast: number; countedBy: 'browser' | 'server' | null };
  moments: Moment[]; concealments: string[]; releases: { name: string; worked: number; tried: number }[];
  asks: Asks[]; promptText: string | null; confidence: 'high' | 'medium' | 'low'; notes: string[];
};

export type PublicationFinding = { publication: string; paywall: 'yes' | 'no' | 'unknown'; vendors: string[]; genres: GenreFinding[]; articles: ArticleFinding[] };

type Read = { visit: Visit; raw: PageFacts; rendered: PageFacts; data: string[] };

const facts = new WeakMap<Visit, Read>();
function read(visit: Visit): Read {
  let r = facts.get(visit);
  if (!r) {
    const raw = readPage(visit.documentHtml, visit.url), rendered = readPage(visit.renderedHtml, visit.url);
    r = { visit, raw, rendered, data: [] };
    facts.set(visit, r);
  }
  return r;
}

const BOT = /just a moment|attention required|access denied|captcha|datadome|px-captcha|are you a (?:human|robot)|verify you are human|pardon our interruption|unusual traffic|acesso negado/i;
const CONSENT = /cookie|consent|privacidad|privacy|lgpd|rgpd|gdpr|parceiros|dados pessoais|prywatno/i;

/** Why a visit says nothing about the Paywall, or null when it does. */
export function unusable(v: Visit): string | null {
  if (v.error || !v.capture) return `error: ${v.error ?? 'nothing captured'}`;
  const c = v.capture;
  if (c.links < 10 && c.bodyChars < 1500 && (BOT.test(c.title) || BOT.test(v.documentHtml.slice(0, 20000)))) return 'bot wall';
  if (v.status && v.status >= 400) return [401, 403, 429].includes(v.status) ? `bot wall (HTTP ${v.status})` : `HTTP ${v.status}`;
  if (new URL(v.finalUrl).pathname === '/' && new URL(v.url).pathname !== '/') return 'redirected to the homepage';
  if (c.bodyChars < 300 && c.links < 5) return 'empty page';
  return null;
}

const ASKING = new RegExp(`${PAY}|${REGISTER}`, 'i');
/** A sponsored link isn't a prompt, even one that sells electronic signatures ("assinatura digital"). */
const isAd = (p: Prompt) => (!p.overlay && /\bpatrocinad[oa]\b|\bsponsored\b/i.test(p.text)) || (p.text.length < 600 && !ASKING.test(p.text));
const signature = (p: Prompt) => tokens(p.text).slice(0, 12).join(' ');

/** Paragraphs repeated across different articles are furniture, not article text. */
function furniture(reads: Read[]): Set<string> {
  const where = new Map<string, Set<string>>();
  for (const r of reads) for (const p of [...r.raw.article, ...r.rendered.article, ...(r.visit.capture?.blocks ?? []).map(b => b.text)]) {
    const k = tokens(p).join(' ');
    (where.get(k) ?? where.set(k, new Set()).get(k)!).add(r.visit.url);
  }
  return new Set([...where].filter(([, urls]) => urls.size > 1).map(([k]) => k));
}

function referenceFor(reads: Read[], common: Set<string>): { paras: string[]; from: string | null; declared: number | null } {
  const clean = (ps: string[]) => ps.filter(p => !common.has(tokens(p).join(' ')));
  // A teaser can be too short to be recognised as an article, so the first
  // long paragraphs on screen that no other page repeats count as clues too.
  const shown = (r: Read) => clean((r.visit.capture?.blocks ?? []).filter(b => tokens(b.text).length >= 15).sort((a, b) => a.y - b.y).map(b => b.text)).slice(0, 2);
  const anchors = new Set(reads.flatMap(r => [...shown(r), ...clean(r.raw.article).slice(0, 4), ...clean(r.rendered.article).slice(0, 4), r.raw.description]).flatMap(runs));
  const declared = Math.max(0, ...reads.map(r => r.raw.declaredWords ?? r.rendered.declaredWords ?? 0)) || null;
  type Candidate = { paras: string[]; from: string; words: number };
  const all: Candidate[] = [];
  const add = (from: string, ps: string[]) => { const paras = clean(ps), words = wordCount(paras); if (words) all.push({ paras, from, words }); };
  for (const r of reads) {
    const c = r.visit.condition;
    if (!r.data.length) {
      const found = [...r.visit.data.map(d => { try { return JSON.parse(d.text); } catch { return null; } }), ...r.raw.embedded].map(j => articleInData(j, anchors));
      r.data = found.sort((a, b) => wordCount(b) - wordCount(a))[0] ?? [];
    }
    add(`document (${c})`, r.raw.article);
    add(`page (${c})`, r.rendered.article);
    add(`metadata (${c})`, r.raw.body.length ? r.raw.body : r.rendered.body);
    add(`data (${c})`, r.data);
  }
  if (!all.length) return { paras: [], from: null, declared };
  const longest = Math.max(...all.map(c => c.words));
  // Prefer a copy whose length matches the declared one. Then prefer sources
  // that hold only the article over a rendered page, which may hold more.
  const matching = declared ? all.filter(c => c.words > declared * 0.75 && c.words < declared * 1.3) : [];
  const pool = matching.length ? matching : all.filter(c => c.words >= longest * 0.7);
  const rank = (c: Candidate) => ['document', 'metadata', 'data', 'page'].findIndex(k => c.from.startsWith(k));
  const pick = pool.sort((a, b) => rank(a) - rank(b) || b.words - a.words)[0];
  return { paras: pick.paras, from: pick.from, declared };
}

function momentOf(v: Visit, arrived: boolean): { moment: Moment; delayMs: number | null } {
  if (!arrived) return { moment: 'server', delayMs: null };
  const most = Math.max(0, ...v.samples.map(s => s.words));
  const off = (s: Visit['samples'][number]) => s.overlay || (v.scrollLocked && s.lock) || s.words < most * 0.6;
  let i = v.samples.length;
  while (i > 0 && off(v.samples[i - 1])) i--;
  const first = v.samples[i];
  if (!first || i === 0) return { moment: 'load', delayMs: null };
  if (first.phase === 'scroll') return { moment: 'scroll', delayMs: null };
  return first.t < 1500 ? { moment: 'load', delayMs: null } : { moment: 'delay', delayMs: first.t };
}

function judgeVisit(r: Read, ref: string[], refWords: number, declared: number | null, promos: Set<string>): VisitFinding {
  const v = r.visit;
  const base = { id: v.id, condition: v.condition, position: v.position, order: v.order, scrollLocked: v.scrollLocked, prompt: null, moment: null, delayMs: null, states: {}, readable: 0, inDocument: 0, inData: 0 };
  const bad = unusable(v);
  if (bad) return { ...base, outcome: 'unusable', reason: bad };
  const c = v.capture!;

  const byState = new Map<BlockState, Set<string>>();
  for (const b of c.blocks) { const s = byState.get(b.state) ?? byState.set(b.state, new Set()).get(b.state)!; for (const x of runs(b.text)) s.add(x); }
  const refRuns = ref.flatMap(runs);
  const tally: Record<string, number> = {};
  for (const x of refRuns) {
    const s = (['visible', 'covered', 'locked', 'clipped', 'blurred', 'faded', 'hidden'] as const).find(k => byState.get(k)?.has(x)) ?? 'absent';
    tally[s] = (tally[s] ?? 0) + 1 / refRuns.length;
  }
  const { visible: readable = 0, ...states } = tally;
  const tail = refRuns.slice(Math.floor(refRuns.length * (1 - TAIL)));
  const tailReadable = tail.filter(x => byState.get('visible')?.has(x)).length / Math.max(1, tail.length);
  const inDocument = Math.max(share(ref, runSet(r.raw.article)), share(ref, runSet(r.raw.body)));
  const inData = share(ref, runSet(r.data));

  // The prompt that stands where the text stops, ignoring ones that also
  // appear on articles anyone can read.
  const refSet = new Set(refRuns);
  const placed = c.blocks.filter(b => runs(b.text).some(x => refSet.has(x)));
  // Gaps before the end are collapsed summaries or posts that didn't load.
  const missingWords = (1 - readable) * refWords;
  const cutOff = refWords >= 60 && missingWords >= 40 && readable < READABLE && (readable < 0.5 || tailReadable < 0.7);
  const stops = Math.max(0, ...placed.filter(b => b.state === 'visible').map(b => b.y));
  const ends = Math.max(stops, ...placed.map(b => b.y));
  // With text missing, a prompt anywhere past the start may have replaced it: a
  // stray line of the article further down doesn't mean the text continues.
  const from = cutOff ? Math.min(stops, ...placed.filter(b => b.state === 'visible').map(b => b.y)) : stops;
  const prompt = c.prompts.filter(p => !isAd(p) && !promos.has(signature(p)) && (p.overlay || (p.y >= from - 200 && p.y <= ends + 1500)))
    .sort((a, b) => Number(b.overlay) - Number(a.overlay) || b.area - a.area)[0] ?? null;
  const out = { ...base, readable, inDocument, inData, states, prompt };

  if (cutOff) {
    const wall = c.overlays.find(o => CONSENT.test(o.text));
    if (!prompt && wall && (states.covered ?? 0) + (states.locked ?? 0) > 0.3) return { ...out, outcome: 'unusable', reason: 'consent wall' };
    const tampered = (states.covered ?? 0) + (states.locked ?? 0) + (states.clipped ?? 0) + (states.blurred ?? 0) + (states.faded ?? 0) > 0.3;
    const declaredPaid = (r.raw.free ?? r.rendered.free) === false;
    if (!prompt && !tampered && !declaredPaid && !v.scrollLocked) return { ...out, outcome: 'unusable', reason: 'text missing, but nothing asks for payment' };
    return { ...out, ...momentOf(v, inDocument >= DELIVERED || inData >= DELIVERED || (states.absent ?? 0) < 0.3), outcome: 'blocked', reason: prompt ? PROMPTED : WITHHELD };
  }
  const declaredPaid = (r.raw.free ?? r.rendered.free) === false;
  const shortOfDeclared = declared !== null && declared > refWords * 1.5 + 50;
  if (prompt && (declaredPaid || shortOfDeclared || refWords < BRIEF)) return { ...out, moment: 'server', outcome: 'blocked', reason: TEASER };
  if (shortOfDeclared && declaredPaid) return { ...out, moment: 'server', outcome: 'blocked', reason: SHORT };
  if (refWords < 60 || (refWords < 150 && !r.raw.articleLike && !r.rendered.articleLike)) return { ...out, outcome: 'unusable', reason: 'not an article' };
  return { ...out, outcome: 'readable', reason: 'all text readable' };
}

const asksOf = (texts: string[]): Asks | null => {
  const reg = texts.some(t => new RegExp(REGISTER, 'i').test(t) && /gr[áa]t|free|gratuit|cadastr|registe-se|registre-se|reg[íi]strate/i.test(t));
  const pay = texts.some(t => /assin(e|ar|atura)|subscri|suscr|prenumer|subskryp|R\$|€|US\$|\/m[êe]s/i.test(t));
  return pay && reg ? 'either' : pay ? 'subscription' : reg ? 'registration' : null;
};

const STATE_NAMES = ['covered', 'locked', 'clipped', 'blurred', 'faded', 'hidden'] as const;

function judgeArticle(reads: Read[], common: Set<string>, promos: Set<string>): ArticleFinding {
  const good = reads.filter(r => !unusable(r.visit));
  const { paras, from, declared } = referenceFor(good, common);
  const words = wordCount(paras);
  const visits = reads.map(r => judgeVisit(r, paras, words, declared, promos)).sort((a, b) => a.order - b.order);
  const first = good[0] ?? reads[0];
  const sections = `${first.raw.section} ${first.raw.types.join(' ')}`;
  const genre: Genre = /opini[aãoó]|\bcolun|editorial|\bblogs?\b/i.test(sections) ? 'opinion' : first.visit.genre;

  const isReader = (v: VisitFinding) => v.condition === 'fresh' || v.condition === 'sequence';
  const asReader = visits.filter(isReader);
  // Once a reader has seen the same text with no prompt, a prompt beside all of it is only an ad.
  if (asReader.some(v => v.outcome === 'readable')) for (const v of visits)
    if (v.reason === TEASER && v.readable >= READABLE) Object.assign(v, { outcome: 'readable', reason: 'all text readable', prompt: null, moment: null });
  const used = asReader.filter(v => v.outcome !== 'unusable');
  const blocked = used.filter(v => v.outcome === 'blocked');
  const fresh = used.filter(isFirstVisit);
  const freshBlocked = fresh.filter(v => v.outcome === 'blocked');
  const out: ArticleFinding = {
    url: first.visit.url, title: first.raw.title || first.rendered.title, genre, verdict: 'inconclusive', why: [], blockedWhen: null,
    referenceWords: words, referenceFrom: from, declaredFree: first.raw.free ?? first.rendered.free, concealment: null, concealedBy: [],
    moment: null, delayMs: null, releases: [], asks: null, promptText: null, vendors: [...new Set(reads.flatMap(r => vendorsOf([...r.visit.hosts, ...r.visit.paywallRequests], r.visit.renderedHtml)))],
    serverCounts: false, needsReleases: false, visits,
  };
  if (!used.length) { out.why = [...new Set(asReader.map(v => v.reason))]; return out; }
  if (!blocked.length) {
    out.verdict = 'open'; out.blockedWhen = 'never';
    if (out.declaredFree === false) out.why.push('declared as paid, but readable');
    return out;
  }
  // Readable in new sessions, then never again: the server is counting.
  const turn = fresh.findIndex(v => v.outcome === 'blocked');
  out.serverCounts = turn > 0 && fresh.slice(turn).every(v => v.outcome === 'blocked');
  out.blockedWhen = !fresh.length ? null : freshBlocked.length === fresh.length ? 'always' : freshBlocked.length && !out.serverCounts ? 'varies' : 'after-allowance';

  const firstBlocked = blocked[0];
  const firstBlockedRead = reads.find(r => r.visit.id === firstBlocked.id)!;
  const byState = STATE_NAMES.filter(s => (firstBlocked.states[s] ?? 0) > 0.1);
  const concealed = byState.reduce((n, s) => n + firstBlocked.states[s]!, 0);
  const absent = firstBlocked.states.absent ?? 0;
  // Text that arrived in any visit, shown or not, was within a browser's reach.
  // But a Paywall drawn over a teaser hides where the teaser stops. A brief text
  // is the whole article only if its length says so, or some visit showed it
  // with no prompt after it. If it is declared as paid that takes a reader's
  // visit, since a Release may have removed the prompt and left the teaser.
  const isTeaser = (v: VisitFinding) => v.reason === TEASER || v.reason === SHORT;
  const doubtful = words < BRIEF && !(declared && declared <= words * 1.5 + 50) && !visits.some(v => v.outcome === 'readable' && (isReader(v) || out.declaredFree !== false));
  const teaserOnly = blocked.every(isTeaser) || (doubtful && visits.some(isTeaser));
  const arrived = !teaserOnly && !doubtful && words >= 60 && visits.some(v => v.outcome !== 'unusable' && Math.max(v.readable, v.inDocument, v.inData) >= DELIVERED);
  if (!arrived) { /* nothing to conceal */ } else if (concealed >= 0.1 && concealed >= absent) { out.concealment = 'overlay'; out.concealedBy = [...byState]; }
  else if (firstBlocked.inDocument >= DELIVERED) out.concealment = 'removal';
  else if (firstBlocked.inData >= DELIVERED) out.concealment = 'unrendered';
  out.moment = teaserOnly ? 'server' : firstBlocked.moment; out.delayMs = teaserOnly ? null : firstBlocked.delayMs;
  out.asks = asksOf([firstBlocked.prompt?.text, ...firstBlockedRead.visit.capture!.overlays.map(o => o.text)].filter((t): t is string => !!t));
  out.promptText = firstBlocked.prompt?.text.slice(0, 200) ?? null;

  const works = (v: VisitFinding) => v.outcome === 'readable' && words >= 60;
  if (out.concealment && firstBlocked.inDocument >= DELIVERED) out.releases.push({ name: 'read-html', works: true });
  if (out.blockedWhen === 'after-allowance') out.releases.push({ name: 'clear-storage', works: !out.serverCounts });
  let tried = 0;
  for (const name of RELEASES) {
    const vs = visits.filter(v => v.condition === name && (v.outcome !== 'unusable'));
    if (!vs.length) continue;
    tried++;
    out.releases.push({ name, works: vs.some(works) });
  }
  if (out.blockedWhen === 'varies') { out.why.push(`blocked in ${freshBlocked.length} of ${fresh.length} first visits`); out.needsReleases = tried === 0; }
  if (arrived) out.verdict = 'soft';
  else if (out.declaredFree === true && tried) out.why.push('declared as free and too short to tell a teaser from a whole article');
  else if (doubtful && !teaserOnly && tried) out.why.push('too short to tell a teaser from a whole article');
  else if (tried >= 3) { out.verdict = 'hard'; out.why.push(`no text after ${tried} Releases`); }
  else { out.why.push(`${doubtful && !teaserOnly ? 'too short to tell a teaser from a whole article' : 'text never arrived'}, Releases not tried yet`); out.needsReleases = true; }
  if (firstBlocked.reason) out.why.push(firstBlocked.reason);
  return out;
}

export function analyseArticles(visits: Visit[]): ArticleFinding[] {
  const byUrl = Map.groupBy(visits.map(read), r => r.visit.url);
  const common = furniture([...byUrl.values()].flat().filter(r => !unusable(r.visit)));
  const none = new Set<string>();
  // First pass finds articles that are plainly readable; prompts seen there
  // are promotions, so the second pass doesn't take them for a Paywall.
  const promos = new Set<string>();
  for (const reads of byUrl.values()) {
    const { paras } = referenceFor(reads.filter(r => !unusable(r.visit)), common);
    const words = wordCount(paras);
    if (words < 250) continue;
    for (const r of reads) {
      const f = judgeVisit(r, paras, words, null, none);
      const teaser = (r.raw.free ?? r.rendered.free) === false || (r.raw.declaredWords ?? 0) > words * 1.5;
      if (f.outcome === 'readable' && !teaser) for (const p of r.visit.capture!.prompts) promos.add(signature(p));
    }
  }
  return [...byUrl.values()].map(reads => judgeArticle(reads, common, promos));
}

function judgeGenre(genre: Genre, all: ArticleFinding[]): GenreFinding {
  const mine = all.filter(a => a.genre === genre);
  const mix = { open: 0, soft: 0, hard: 0, inconclusive: 0 };
  for (const a of mine) mix[a.verdict]++;
  const judged = mine.filter(a => a.verdict !== 'inconclusive');
  const paywalled = judged.filter(a => a.verdict !== 'open');
  // Once the server's count has run out every article is blocked, so a block
  // only speaks for the article itself if another was still readable later.
  const counted = mine.some(a => a.serverCounts);
  const lastFree = Math.max(0, ...mine.flatMap(a => a.visits.filter(v => isFirstVisit(v) && v.outcome === 'readable').map(v => v.order)));
  // An earlier run, or anyone sharing the IP, may have used the count up already.
  // Then a block says nothing about the article itself.
  const spent = paywalled.filter(a => a.blockedWhen === 'always' && SPENT.test(a.promptText ?? '') && !a.visits.some(v => v.order < lastFree));
  const always = paywalled.filter(a => a.blockedWhen === 'always' && !spent.length && (!counted || a.visits.some(v => v.outcome === 'blocked' && v.order < lastFree)));
  const notes: string[] = [];
  const triggers: GenreFinding['triggers'] = [];
  const firstTime = judged.filter(a => a.visits.some(v => isFirstVisit(v) && v.outcome !== 'unusable'));
  if (always.length) {
    const every = always.length === firstTime.length && always.length >= 3;
    const paid = firstTime.filter(a => a.declaredFree === false);
    const matches = paid.length > 0 && paid.length === always.length && paid.every(a => always.includes(a));
    triggers.push({ kind: every ? 'every-article' : 'selected-articles', detail: `${always.length} of ${firstTime.length} blocked on the first visit${!every && matches ? '; exactly the ones declared as paid' : ''}` });
  }
  const seq = mine.flatMap(a => a.visits.filter(v => v.condition === 'sequence' && v.outcome !== 'unusable').map(v => ({ a, v }))).sort((x, y) => x.v.position - y.v.position);
  const hit = seq.find(({ a, v }) => v.outcome === 'blocked' && (counted || a.blockedWhen !== 'always'));
  const readTo = Math.max(0, ...seq.filter(s => s.v.outcome === 'readable' && (!hit || s.v.position < hit.v.position)).map(s => s.v.position));
  const allowance: GenreFinding['allowance'] = { free: null, atLeast: readTo, countedBy: null };
  if (hit) {
    const control = hit.a.visits.filter(v => v.condition === 'fresh' && v.order > hit.v.order && v.outcome !== 'unusable');
    // Some Paywalls appear once and then let the reader go on.
    const again = seq.filter(s => s.v.outcome === 'readable' && s.v.position > hit.v.position).length;
    allowance.free = again ? null : hit.v.position - 1;
    allowance.countedBy = !control.length ? null : control.some(v => v.outcome === 'readable') ? 'browser' : 'server';
    triggers.push({ kind: 'allowance', detail: `blocked ${again ? 'at' : 'from'} article ${hit.v.position}${again ? `, but ${again} later one(s) in the same session were readable` : ''}${allowance.countedBy === 'browser' ? '; a new session reads it again' : ''}` });
  }
  if (spent.length) {
    triggers.push({ kind: 'allowance', detail: 'the prompt says it was already used up on the first visit' });
    Object.assign(allowance, { free: null, countedBy: 'server' });
    notes.push('the Allowance seems used up for this IP, so its size is unknown: run again from another network or on another day');
  }
  if (counted) {
    notes.push('an article readable earlier became blocked in new sessions too: the count is kept by the server, probably per IP');
    Object.assign(allowance, { free: null, countedBy: 'server' });
    if (!hit) triggers.push({ kind: 'allowance', detail: 'counted across sessions' });
  }
  const varies = mine.filter(a => a.blockedWhen === 'varies').length;
  if (varies) notes.push(`${varies} article(s) were blocked in some first visits only`);
  for (const [why, n] of Object.entries(Object.groupBy(mine.filter(a => a.verdict === 'inconclusive'), a => a.why[0] ?? 'unknown')).map(([w, xs]) => [w, xs!.length] as const)) notes.push(`${n} inconclusive: ${why}`);

  const names = [...new Set(paywalled.flatMap(a => a.releases.map(r => r.name)))];
  const soft = paywalled.filter(a => a.verdict === 'soft').length;
  const paywall = paywalled.length ? 'yes' : judged.length >= 3 ? 'no' : 'unknown';
  const settled = judged.length / Math.max(1, mine.length);
  const prompted = paywalled.filter(a => a.promptText).length;
  // Nothing blocked, yet something says a Paywall exists: the Allowance may be
  // larger than the articles opened in a row.
  const hinted = paywall === 'no' && mine.some(a => a.vendors.length > 0 || a.declaredFree === false);
  if (hinted) notes.push(`nothing was blocked, but the pages load a Paywall vendor or declare articles as paid: an Allowance larger than the ${allowance.atLeast} article(s) read in a row is possible`);
  const confidence = judged.length >= 3 && settled >= 0.75 && !varies && !spent.length && !hinted && (paywall === 'no' || prompted >= paywalled.length / 2) ? 'high' : judged.length >= 2 && settled >= 0.5 ? 'medium' : 'low';
  return {
    genre, articles: mine.length, mix, paywall, kind: !paywalled.length ? null : soft === paywalled.length ? 'soft' : soft === 0 ? 'hard' : 'mixed',
    triggers, allowance, moments: [...new Set(paywalled.map(a => a.moment).filter(m => m !== null))],
    concealments: [...new Set(paywalled.filter(a => a.concealment).map(a => a.concealment + (a.concealedBy.length ? ` (${a.concealedBy.join(', ')})` : '')))],
    releases: names.map(name => { const rs = paywalled.flatMap(a => a.releases.filter(r => r.name === name)); return { name, worked: rs.filter(r => r.works).length, tried: rs.length }; }),
    asks: [...new Set(paywalled.map(a => a.asks).filter(a => a !== null))], promptText: paywalled.find(a => a.promptText)?.promptText ?? null, confidence, notes,
  };
}

export function analyse(publication: string, visits: Visit[]): PublicationFinding {
  const articles = analyseArticles(visits);
  // With the server's count used up, "no Release worked" says nothing about the article.
  for (const g of ['news', 'opinion'] as const) {
    const mine = articles.filter(a => a.genre === g), flip = Math.min(...mine.filter(a => a.serverCounts).flatMap(a => a.visits.filter(v => v.outcome === 'blocked').map(v => v.order)));
    const lastFree = Math.max(0, ...mine.flatMap(a => a.visits.filter(v => isFirstVisit(v) && v.outcome === 'readable').map(v => v.order)));
    if (Number.isFinite(flip)) for (const a of mine) if (a.verdict === 'hard' && a.visits.every(v => v.order > lastFree)) Object.assign(a, { verdict: 'inconclusive', why: ['only visited after the server\'s count ran out'] });
  }
  for (const a of articles) if (a.verdict === 'hard' && a.blockedWhen === 'always' && SPENT.test(a.promptText ?? '')) Object.assign(a, { verdict: 'inconclusive', why: ['the prompt says the Allowance was already used up'] });
  const genres = (['news', 'opinion'] as const).filter(g => articles.some(a => a.genre === g)).map(g => judgeGenre(g, articles));
  const walls = genres.map(g => g.paywall);
  return { publication, paywall: walls.includes('yes') ? 'yes' : walls.length && walls.every(w => w === 'no') ? 'no' : 'unknown', vendors: [...new Set(articles.flatMap(a => a.vendors))], genres, articles };
}
