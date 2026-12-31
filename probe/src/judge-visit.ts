// What one visit showed: could the reader see the article, and if not, why?
import { drawnOver, isReader, type Problem, type VisitFinding } from './findings.ts';
import { movedHost } from './hosts.ts';
import { HELD, PROMPT, REGISTER, TO_READ_ON } from './prompts.ts';
import { declaredFree, isLong, isShort, isWhole, type Read, type Reference } from './reference.ts';
import { runs, runSet, share, tokens } from './text.ts';
import { HIDDEN_STATES, type BlockState, type Moment, type Prompt, type Visit } from './types.ts';

/** Readable means nearly all of the reference is in front of the reader. */
export const READABLE = 0.85;
export const DELIVERED = 0.8;
/** More of the article than this under an overlay, and the overlay is what stops the reader. */
export const DRAWN_OVER = 0.3;
/** The last part of the article, where a Paywall that withholds text always bites. */
const TAIL = 0.4;
/** Too few words to be judged as an article. */
export const TOO_SHORT = 60;
/** Fewer words than this, on an article declared as paid and followed by a prompt, are a teaser. */
const TEASER = 100;

const BOT = /just a moment|attention required|access denied|captcha|datadome|px-captcha|are you a (?:human|robot)|verify you are human|pardon our interruption|unusual traffic|acesso negado/i;
const CONSENT = /cookie|consent|privacidad|privacy|lgpd|rgpd|gdpr|parceiros|dados pessoais|prywatno/i;

/** The host a visit ended on, when that isn't the one asked for. */
export const movedTo = (v: Visit) => /^https?:/.test(v.finalUrl) ? movedHost(v.url, v.finalUrl) : null;

type Failure = { problem: Problem; reason: string };

/** Why a visit says nothing about the Paywall, or null when it does. */
export function unusable(v: Visit): Failure | null {
  if (v.error || !v.capture) return { problem: 'error', reason: `error: ${v.error ?? 'nothing captured'}` };
  const c = v.capture;
  if (c.links < 10 && c.bodyChars < 1500 && (BOT.test(c.title) || BOT.test(v.documentHtml.slice(0, 20000)))) return { problem: 'bot-wall', reason: 'Bot wall' };
  if (v.status && v.status >= 400) return [403, 429].includes(v.status) ? { problem: 'bot-wall', reason: `Bot wall (HTTP ${v.status})` } : { problem: [401, 402].includes(v.status) ? 'refused' : 'http', reason: `HTTP ${v.status}` };
  const asked = new URL(v.url), got = new URL(v.finalUrl);
  if (got.pathname === '/' && asked.pathname !== '/') return { problem: 'homepage', reason: 'redirected to the homepage' };
  // Publications move and keep the path; a login or subscription page doesn't.
  if (movedTo(v) && got.pathname !== asked.pathname) return { problem: 'elsewhere', reason: `redirected to ${got.hostname}` };
  if (c.bodyChars < 300 && c.links < 5) return { problem: 'empty', reason: 'empty page' };
  return null;
}

const ASKING = new RegExp(PROMPT, 'i');
/** Asks for an address to send news to. One that also speaks of the article, or of access to it, may be the price of reading on. */
const offersNewsletter = (p: Prompt) => /newsletter|bolet[ií][mn]\b/i.test(p.text)
  && !/acess|access|assinantes|subscribers|suscriptores|R\$|€|\bl(?:er|eia|endo|eer)\b|\bread|continu|conte[úu]do|content|mat[ée]ria|artigo|art[íi]culo|article|story|desbloq|unlock/i.test(p.text);
const asksToReadOn = (p: Prompt) => new RegExp(TO_READ_ON, 'i').test(p.text);
/** A sponsored link isn't a prompt, even one that sells electronic signatures ("assinatura digital"). */
const isAd = (p: Prompt) => (!p.overlay && /\bpatrocinad[oa]\b|\bsponsored\b/i.test(p.text)) || offersNewsletter(p) || (p.text.length < 600 && !ASKING.test(p.text));
/** A consent dialog that sells a subscription to those who refuse is still a Consent wall. */
const wantsConsent = (p: Prompt) => p.overlay && /\bcookies?\b|rastread|traceurs|trackers/i.test(p.text)
  && /aceit|acept|accept|agree|concord|consent|akzept|einwillig|zgadza|akcept/i.test(p.text) && !new RegExp(`${HELD}|${REGISTER}`, 'i').test(p.text);
const signature = (p: Prompt) => tokens(p.text).slice(0, 12).join(' ');

function momentOf(v: Visit, arrived: boolean, prompt: Prompt | null): { moment: Moment; delayMs: number | null } {
  if (!arrived) return { moment: 'server', delayMs: null };
  const most = Math.max(0, ...v.samples.map(s => s.words));
  // Where the Paywall stands in the page, an overlay is something else, such as an ad.
  const off = (s: Visit['samples'][number]) => (s.overlay && prompt?.overlay !== false) || (v.scrollLocked && s.lock) || s.words < most * 0.6;
  let i = v.samples.length;
  while (i > 0 && off(v.samples[i - 1])) i--;
  const first = v.samples[i];
  if (!first || i === 0) return { moment: 'load', delayMs: null };
  if (first.phase === 'scroll') return { moment: 'scroll', delayMs: null };
  return first.t < 1500 ? { moment: 'load', delayMs: null } : { moment: 'delay', delayMs: first.t };
}

export function judgeVisit(r: Read, ref: Reference, promos: Set<string>): VisitFinding {
  const v = r.visit;
  const base: VisitFinding = { candidateGenre: v.genre, id: v.id, condition: v.condition, position: v.position, order: v.order, scrollLocked: v.scrollLocked, outcome: 'unusable', problem: null, cause: null, reason: '', prompt: null, moment: null, delayMs: null, states: {}, readable: 0, inDocument: 0, inData: 0, inHtml: 0 };
  const bad = unusable(v);
  // By itself this may be a dead address as well as a Paywall. The other visits tell.
  if (bad) return { ...base, ...bad, prompt: v.capture?.prompts.find(p => !isAd(p)) ?? null };
  const c = v.capture!;

  const byState = new Map<BlockState, Set<string>>();
  for (const b of c.blocks) { const s = byState.get(b.state) ?? byState.set(b.state, new Set()).get(b.state)!; for (const x of runs(b.text)) s.add(x); }
  const refRuns = ref.paras.flatMap(runs);
  const tally: Record<string, number> = {};
  for (const x of refRuns) {
    const s = (['visible', ...HIDDEN_STATES] as const).find(k => byState.get(k)?.has(x)) ?? 'absent';
    tally[s] = (tally[s] ?? 0) + 1 / refRuns.length;
  }
  const { visible: readable = 0, ...states } = tally;
  const tail = refRuns.slice(Math.floor(refRuns.length * (1 - TAIL)));
  const tailReadable = tail.filter(x => byState.get('visible')?.has(x)).length / Math.max(1, tail.length);
  const inDocument = share(ref.paras, runSet(r.raw.article));
  const inMetadata = share(ref.paras, runSet(r.raw.body));
  const inData = Math.max(inMetadata, share(ref.paras, runSet(r.data)));
  const inHtml = Math.max(inDocument, inMetadata);

  const refSet = new Set(refRuns);
  const placed = c.blocks.filter(b => runs(b.text).some(x => refSet.has(x)));
  // Gaps before the end are collapsed summaries or posts that didn't load.
  const missingWords = (1 - readable) * ref.words;
  const cutOff = ref.words >= TOO_SHORT && missingWords >= 40 && readable < READABLE && (readable < 0.5 || tailReadable < 0.7);
  const stops = Math.max(0, ...placed.filter(b => b.state === 'visible').map(b => b.y));
  const ends = Math.max(stops, ...placed.map(b => b.y));
  // With text missing, a prompt anywhere past the start may have replaced it: a
  // stray line of the article further down doesn't mean the text continues.
  const from = cutOff ? Math.min(stops, ...placed.filter(b => b.state === 'visible').map(b => b.y)) : stops;
  // An overlay on top of most of the text is the Paywall. Any other may be an ad over a page with a Paywall in it.
  const explains = (p: Prompt) => asksToReadOn(p) && (p.overlay || (stops > 0 && p.y >= stops - 200));
  const over = (states.covered ?? 0) + (states.locked ?? 0) > 0.5;
  // The prompt that stands where the text stops. One that also appears beside
  // whole articles doesn't explain missing text. But after text that may be a
  // teaser it leaves the doubt any other prompt would.
  const prompt = c.prompts.filter(p => !isAd(p) && !wantsConsent(p) && !(cutOff && promos.has(signature(p))) && (p.overlay || (p.y >= from - 200 && p.y <= ends + 1500)))
    .sort((a, b) => (over ? 0 : Number(explains(b)) - Number(explains(a))) || Number(b.overlay) - Number(a.overlay) || b.area - a.area)[0] ?? null;
  const out: VisitFinding = { ...base, readable, inDocument, inData, inHtml, states, prompt };

  const paid = declaredFree(r) === false;

  if (cutOff) {
    const consent = c.overlays.find(o => CONSENT.test(o.text));
    if (!prompt && consent && drawnOver(out) > DRAWN_OVER) return { ...out, problem: 'consent-wall', reason: 'Consent wall' };
    // An ad that won't close covers the text too, so that alone shows no Paywall.
    const tampered = (states.clipped ?? 0) + (states.blurred ?? 0) + (states.faded ?? 0) > DRAWN_OVER;
    if (!prompt && !tampered && !paid && !v.scrollLocked) return { ...out, problem: 'unexplained', reason: 'text missing, but nothing asks for payment' };
    return { ...out, ...momentOf(v, inDocument >= DELIVERED || inData >= DELIVERED || (states.absent ?? 0) < 0.3, prompt), outcome: 'blocked', cause: 'withheld', reason: prompt ? 'text withheld and a prompt shown' : 'text withheld' };
  }
  // All the known text is there. Only its length can say whether that is all of
  // it: a prompt can follow a teaser or a whole article alike.
  // A declared length may be wrong, so it isn't enough on an article declared as free.
  if (isShort(ref) && !isLong(ref) && declaredFree(r) !== true && (paid || (prompt && !promos.has(signature(prompt))))) return { ...out, moment: 'server', outcome: 'blocked', cause: 'short', reason: 'shorter than its declared length' };
  if (prompt && paid && ref.words < TEASER && !isWhole(ref, declaredFree(r) === true)) return { ...out, moment: 'server', outcome: 'blocked', cause: 'teaser', reason: 'only a teaser arrived, followed by a prompt' };
  if (isShort(ref)) return { ...out, outcome: 'unclear', reason: 'all known text readable, but the page declares a longer one' };
  if ((prompt || paid) && !isWhole(ref, declaredFree(r) === true)) return { ...out, outcome: 'unclear', reason: `${prompt ? 'a prompt follows the text' : 'declared as paid'}, and nothing says whether the text is whole` };
  if (ref.words < TOO_SHORT || (ref.words < 150 && !r.raw.articleLike && !r.rendered.articleLike)) return { ...out, problem: 'not-article', reason: 'not an article' };
  return { ...out, outcome: 'readable', reason: 'all text readable' };
}

/** Prompts seen beside an article known to be whole are ads, here and on every other article. */
export function promotions(r: Read, ref: Reference): string[] {
  // Declared as paid, a long text may still be a teaser unless its length says otherwise.
  if (!isReader(r.visit) || !isWhole(ref, declaredFree(r) === true) || (declaredFree(r) === false && ref.declared === null)) return [];
  return judgeVisit(r, ref, new Set()).outcome === 'readable' ? r.visit.capture!.prompts.map(signature) : [];
}
