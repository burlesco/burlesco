// What the visits to one article say together: its verdict, and how the Paywall works on it.
import { drawnOver, isFirstVisit, isReader, isTurnedAway, type ArticleFinding, type VisitFinding } from './findings.ts';
import { namesOpinion } from './genre.ts';
import { DELIVERED, DRAWN_OVER, judgeVisit, movedTo, TOO_SHORT, unusable } from './judge-visit.ts';
import { LOGIN, PAY, REGISTER } from './prompts.ts';
import { declaredFree, isLong, isShort, isWhole, referenceFor, type Read, type Reference } from './reference.ts';
import { HIDDEN_STATES, RELEASES, type Asks, type Genre } from './types.ts';
import { vendorsOf } from './vendors.ts';

/** Below this many words, text a Paywall held back may itself be only a teaser. */
const BRIEF = 200;
const UNCLEAR = 'nothing says whether the text is a teaser or the whole article';

/** What the prompts want: money, an account, or either. */
const asksOf = (texts: string[]): Asks | null => {
  const has = (words: string) => texts.some(t => new RegExp(words, 'i').test(t));
  const pay = has(String.raw`${PAY}|R\$|€|US\$|/m[êe]s`);
  // Beside an offer to pay, a login is for those who already did.
  const reg = pay ? texts.some(t => new RegExp(REGISTER, 'i').test(t) && /gr[áa]t|free|gratuit|cadastr|registe-se|registre-se|reg[íi]strate/i.test(t)) : has(`${REGISTER}|${LOGIN}`);
  return pay && reg ? 'either' : pay ? 'subscription' : reg ? 'registration' : null;
};

/** Was only the start of the article ever sent? `unknown` when the evidence allows both. */
function extentOf(ref: Reference, visits: VisitFinding[], firstBlocked: VisitFinding): 'whole' | 'teaser' | 'unknown' {
  const endsShort = (v: VisitFinding) => v.cause === 'teaser' || v.cause === 'short';
  const asReader = visits.filter(v => isReader(v) && v.outcome !== 'unusable');
  if (asReader.some(v => v.outcome === 'blocked') && asReader.filter(v => v.outcome === 'blocked').every(endsShort)) {
    // The same text without its prompt, or with it: a teaser whose prompt failed to appear, or a brief beside an ad.
    return asReader.every(endsShort) || isShort(ref) ? 'teaser' : 'unknown';
  }
  if (isLong(ref) || isWhole(ref) || visits.some(v => v.outcome === 'readable')) return 'whole';
  if (visits.some(endsShort)) return 'teaser';
  // A Paywall drawn over the text, or fading it out, hides where that text stops.
  const { clipped = 0, blurred = 0, faded = 0, hidden = 0, absent = 0 } = firstBlocked.states;
  const over = drawnOver(firstBlocked), obscured = over + clipped + blurred + faded > hidden + absent;
  // The reader was cut off before a point that other readers got past.
  if (over <= DRAWN_OVER && asReader.some(v => v.outcome === 'unclear')) return 'whole';
  return isShort(ref) || ref.words < BRIEF || over > DRAWN_OVER || obscured || visits.some(v => v.outcome === 'unclear') ? 'unknown' : 'whole';
}

export function judgeArticle(reads: Read[], common: Set<string>, promos: Set<string>): ArticleFinding {
  const good = reads.filter(r => !unusable(r.visit));
  const ref = referenceFor(good, common);
  const visits = reads.map(r => judgeVisit(r, ref, promos)).sort((a, b) => a.order - b.order);
  const first = good[0] ?? reads[0];
  const sections = `${first.raw.section} ${first.raw.types.join(' ')}`;
  const genre: Genre = namesOpinion(sections) ? 'opinion' : first.visit.genre;

  const asReader = visits.filter(isReader);
  // Turned away from an article that other readers got: that is a Paywall at work.
  if (asReader.some(v => v.outcome === 'readable')) for (const v of asReader)
    if (isTurnedAway(v)) { v.outcome = 'blocked'; v.cause = 'withheld'; v.moment = 'server'; v.states = { absent: 1 }; }
  const used = asReader.filter(v => v.outcome !== 'unusable');
  const blocked = used.filter(v => v.outcome === 'blocked');
  const fresh = used.filter(isFirstVisit);
  const freshBlocked = fresh.filter(v => v.outcome === 'blocked');
  const out: ArticleFinding = {
    url: first.visit.url, title: first.raw.title || first.rendered.title, genre, verdict: 'inconclusive', why: [], blockedWhen: null,
    referenceWords: ref.words, referenceFrom: ref.from, declaredFree: declaredFree(first), concealment: null, concealedBy: [],
    moment: null, delayMs: null, releases: [], asks: null, promptText: null, vendors: [...new Set(reads.flatMap(r => vendorsOf([...r.visit.hosts, ...r.visit.paywallRequests], r.visit.renderedHtml)))],
    movedTo: movedTo(first.visit), serverCounts: false, needsReleases: false, inferred: false,
    knownWhole: declaredFree(first) === true || (isWhole(ref) && (ref.declared !== null || !visits.some(v => v.prompt))), visits,
  };
  const tried = RELEASES.filter(name => visits.some(v => v.condition === name && v.outcome !== 'unusable'));
  if (!used.length) { out.why = [...new Set(asReader.map(v => v.reason))]; return out; }
  if (!blocked.length) {
    const unclear = used.find(v => v.outcome === 'unclear');
    // A Release may bring a longer copy, which would settle it.
    if (unclear) { out.why = [unclear.reason]; out.needsReleases = !tried.length; return out; }
    out.verdict = 'open'; out.blockedWhen = 'never';
    if (out.declaredFree === false) out.why.push('declared as paid, but readable');
    return out;
  }
  // Readable, then never again even in new sessions: the server is counting.
  const turn = freshBlocked[0]?.order ?? 0;
  out.serverCounts = used.some(v => v.outcome === 'readable' && v.order < turn) && fresh.every(v => v.order < turn || v.outcome === 'blocked');
  out.blockedWhen = !fresh.length ? null : freshBlocked.length === fresh.length ? 'always' : freshBlocked.length && !out.serverCounts ? 'varies' : 'after-allowance';

  const firstBlocked = blocked[0];
  const firstBlockedRead = reads.find(r => r.visit.id === firstBlocked.id)!;
  const byState = HIDDEN_STATES.filter(s => (firstBlocked.states[s] ?? 0) > 0.1);
  const concealed = byState.reduce((n, s) => n + firstBlocked.states[s]!, 0);
  const absent = firstBlocked.states.absent ?? 0;
  const extent = extentOf(ref, visits, firstBlocked);
  // Text that arrived in any visit, shown or not, was within a browser's reach.
  const arrived = extent === 'whole' && ref.words >= TOO_SHORT && visits.some(v => v.outcome !== 'unusable' && Math.max(v.readable, v.inDocument, v.inData) >= DELIVERED);
  if (!arrived) { /* nothing to conceal */ } else if (concealed >= 0.1 && concealed >= absent) { out.concealment = 'overlay'; out.concealedBy = [...byState]; }
  else if (firstBlocked.inDocument >= DELIVERED) out.concealment = 'removal';
  else if (firstBlocked.inData >= DELIVERED) out.concealment = 'unrendered';
  out.moment = extent === 'teaser' ? 'server' : firstBlocked.moment; out.delayMs = extent === 'teaser' ? null : firstBlocked.delayMs;
  out.asks = asksOf([firstBlocked.prompt?.text, ...(firstBlockedRead.visit.capture?.overlays ?? []).map(o => o.text)].filter((t): t is string => !!t));
  out.promptText = firstBlocked.prompt?.text.slice(0, 200) ?? null;

  // Once the text is known to be whole, showing all of it is enough, even with a prompt after it.
  const works = (v: VisitFinding) => (v.outcome === 'readable' || (v.outcome === 'unclear' && extent === 'whole')) && ref.words >= TOO_SHORT;
  if (out.concealment && firstBlocked.inHtml >= DELIVERED) out.releases.push({ name: 'read-html', works: true });
  if (out.blockedWhen === 'after-allowance') out.releases.push({ name: 'clear-storage', works: !out.serverCounts });
  for (const name of tried) out.releases.push({ name, works: visits.some(v => v.condition === name && works(v)) });

  if (out.blockedWhen === 'varies') { out.why.push(`blocked in ${freshBlocked.length} of ${fresh.length} first visits`); out.needsReleases = !tried.length; }
  if (arrived) out.verdict = 'soft';
  else if (tried.length < 3) { out.why.push(`${extent === 'unknown' ? UNCLEAR : 'text never arrived'}, Releases not tried yet`); out.needsReleases = true; }
  else if (extent === 'unknown') out.why.push(UNCLEAR);
  else { out.verdict = 'hard'; out.inferred = extent === 'teaser' && !(isShort(ref) && out.declaredFree === false); out.why.push(`no text after ${tried.length} Releases`); }
  out.why.push(firstBlocked.reason);
  return out;
}
