// What the articles of one Genre say together: is there a Paywall, and what triggers it?
import { isFirstVisit, isReader, lastFreeVisit, mayBeCounted, ranOut, type ArticleFinding, type GenreFinding } from './findings.ts';
import { GENRES, type Genre } from './types.ts';

/** Blocked articles needed, with none open, to be sure that every article is paid. */
const EVERY = 8;

export function judgeGenre(genre: Genre, all: ArticleFinding[]): GenreFinding {
  const mine = all.filter(a => a.genre === genre);
  const mix = { open: 0, soft: 0, hard: 0, inconclusive: 0 };
  for (const a of mine) mix[a.verdict]++;
  const judged = mine.filter(a => a.verdict !== 'inconclusive');
  const paywalled = judged.filter(a => a.verdict !== 'open');
  // Once the server's count has run out every article is blocked, so a block
  // only speaks for the article itself if another was still readable later.
  const counted = mine.some(a => a.serverCounts);
  const lastFree = lastFreeVisit(mine);
  // An earlier run, or anyone sharing the IP, may have used the count up already.
  // Then a block says nothing about the article itself.
  const spent = paywalled.filter(a => ranOut(a, all));
  const always = paywalled.filter(a => a.blockedWhen === 'always' && !spent.length && (!counted || a.visits.some(v => v.outcome === 'blocked' && v.order < lastFree)));
  const firstTime = judged.filter(a => a.visits.some(v => isFirstVisit(v) && v.outcome !== 'unusable'));
  const every = always.length === firstTime.length && !judged.some(a => a.verdict === 'open');
  const uncertain = always.length > 0 && !counted && mayBeCounted(genre, all, every ? 'some' : 'all');
  const notes: string[] = [];
  /** A note that also rules out high confidence. */
  let doubted = false;
  const doubt = (note: string) => { notes.push(note); doubted = true; };
  const triggers: GenreFinding['triggers'] = [];
  if (always.length) {
    // The text of some may be a whole brief or only a teaser.
    const unclear = mine.filter(a => a.verdict === 'inconclusive' && !a.visits.some(v => v.outcome === 'blocked') && a.visits.some(v => v.outcome === 'unclear')).length;
    if (every && unclear) doubt(`${unclear} article(s) were not blocked but may be teasers, so either every article is paid or only some are`);
    if (every && !uncertain && !unclear && always.length < EVERY) doubt(`only ${always.length} articles were judged, so a few open ones are possible`);
    const paid = firstTime.filter(a => a.declaredFree === false);
    const matches = paid.length > 0 && paid.length === always.length && paid.every(a => always.includes(a));
    triggers.push({ kind: uncertain || (every && unclear) ? 'inconclusive' : every ? 'every-article' : 'selected-articles', detail: `${always.length} of ${firstTime.length} blocked on the first visit${!every && matches ? '; exactly the ones declared as paid' : ''}` });
  }
  const { allowance, trigger, lost, reached, hit } = readInARow(genre, all, counted);
  if (trigger) triggers.push(trigger);
  const keptByServer = () => { allowance.free = null; allowance.atMost = null; allowance.countedBy = 'server'; };
  if (reached && !hit && !paywalled.length) doubt('one reader was blocked after some articles, but only on the other Genre');
  if (spent.length) {
    triggers.push({ kind: 'allowance', detail: 'the prompt says it was already used up' });
    keptByServer();
    doubt('the Allowance seems used up for this IP, so its size is unknown: run again from another network or on another day');
  }
  if (counted) {
    notes.push('an article readable earlier became blocked in new sessions too: the count is kept by the server, probably per IP');
    keptByServer();
    if (!hit && !spent.length) triggers.push({ kind: 'allowance', detail: 'counted across sessions' });
  }
  const varies = mine.filter(a => a.blockedWhen === 'varies').length;
  if (varies) doubt(`${varies} article(s) were blocked in some first visits only`);
  for (const [why, n] of Object.entries(Object.groupBy(mine.filter(a => a.verdict === 'inconclusive'), a => a.why[0] ?? 'unknown')).map(([w, xs]) => [w, xs!.length] as const)) notes.push(`${n} inconclusive: ${why}`);

  const names = [...new Set(paywalled.flatMap(a => a.releases.map(r => r.name)))];
  if (paywalled.length && !names.some(n => n !== 'clear-storage' && n !== 'read-html') && allowance.countedBy === 'browser') notes.push('the other Releases were not tried: a new session is enough to read the text');
  const soft = paywalled.filter(a => a.verdict === 'soft').length;
  const settled = judged.length / Math.max(1, mine.length);
  const enough = judged.length >= 3 && settled >= 0.75;
  // An inconclusive article may be one of the few that are paid.
  const unsettled = mine.filter(a => a.verdict === 'inconclusive');
  const withheld = unsettled.some(a => a.declaredFree === false || a.visits.some(v => v.problem === 'refused' || v.problem === 'unexplained'));
  const paywall = paywalled.length ? 'yes' : enough && !withheld ? 'no' : 'unknown';
  const suspects = unsettled.filter(a => a.visits.some(v => v.prompt || v.outcome === 'unclear' || v.outcome === 'blocked')).length;
  if (paywall === 'no' && suspects) doubt(`${suspects} of the inconclusive article(s) show a prompt, hide text or may be cut short, so a few paid articles are possible`);
  // Wording can't settle this: a teaser may end in a prompt no list foresees.
  const opened = mine.filter(a => a.verdict === 'open'), whole = opened.filter(a => a.knownWhole).length;
  if (paywall === 'no' && whole < 2) doubt(`${opened.length - whole} of the open article(s) may be teasers: nothing says how long the whole text is`);
  const cut = all.filter(a => a.verdict === 'open' && a.visits.some(v => isReader(v) && v.problem === 'unexplained')).length;
  if (paywall === 'no' && cut) doubt(`${cut} open article(s) had text missing in some visits, with no prompt to explain it`);
  const prompted = paywalled.filter(a => a.promptText).length;
  // Nothing blocked, yet something says a Paywall exists: the Allowance may be
  // larger than the articles opened in a row.
  const hinted = paywall === 'no' && mine.some(a => a.vendors.length > 0 || a.declaredFree === false);
  if (hinted) doubt(`nothing was blocked, but the pages load a Paywall script or declare articles as paid: an Allowance larger than the ${allowance.atLeast} article(s) read in a row is possible`);
  // One count can cover both Genres, and this one may have been read before it ran out.
  const other = GENRES.find(g => g !== genre)!;
  const shared = paywall === 'no' && (mayBeCounted(other, all) || all.some(a => a.genre === other && (a.serverCounts || ranOut(a, all))));
  if (shared) doubt('nothing was blocked, but the other Genre may have an Allowance counted by the server, which could cover this one too');
  if (lost) doubt(`the last ${lost} page(s) opened in a row gave no article, so an Allowance can't be ruled out`);
  if (uncertain) doubt(`no new article opened after ${every ? 'some' : 'the first'} of these blocks: either these articles are paid, or an Allowance counted by the server ran out`);
  const silent = paywalled.filter(a => a.asks === null).length;
  if (silent > paywalled.length / 2) doubt(`${silent} of the blocked article(s) asked for no payment or registration, so something else may hide the text`);
  const inferred = paywalled.filter(a => a.inferred).length;
  if (inferred) doubt(`${inferred} article(s) judged only by how short the text is`);
  const confidence = enough && !doubted && paywall !== 'unknown' && (paywall === 'no' || prompted >= paywalled.length / 2) ? 'high' : judged.length >= 2 && settled >= 0.5 ? 'medium' : 'low';
  return {
    genre, articles: mine.length, mix, paywall, kind: !paywalled.length ? null : soft === paywalled.length ? 'soft' : soft === 0 ? 'hard' : 'mixed',
    triggers, allowance, moments: [...new Set(paywalled.map(a => a.moment).filter(m => m !== null))],
    concealments: [...new Set(paywalled.filter(a => a.concealment).map(a => a.concealment + (a.concealedBy.length ? ` (${a.concealedBy.join(', ')})` : '')))],
    releases: names.map(name => { const rs = paywalled.flatMap(a => a.releases.filter(r => r.name === name)); return { name, worked: rs.filter(r => r.works).length, tried: rs.length }; }),
    asks: [...new Set(paywalled.map(a => a.asks).filter(a => a !== null))], promptText: paywalled.find(a => a.promptText)?.promptText ?? null, confidence, notes,
  };
}

/** What the articles one reader opened in a row say about an Allowance. */
function readInARow(genre: Genre, all: ArticleFinding[], counted: boolean) {
  const mine = all.filter(a => a.genre === genre);
  let trigger: GenreFinding['triggers'][number] | null = null;
  // One reader's count covers every article opened, even one whose metadata puts it in the other Genre.
  const inRow = all.flatMap(a => a.visits.filter(v => v.condition === 'sequence').map(v => ({ a, v })));
  const reader = inRow.some(s => s.v.candidateGenre === genre) ? genre : inRow.find(s => s.a.genre === genre)?.v.candidateGenre;
  const opened = inRow.filter(s => s.v.candidateGenre === reader).sort((x, y) => x.v.position - y.v.position);
  const seq = opened.filter(s => s.v.outcome !== 'unusable');
  const reached = seq.find(({ a, v }) => v.outcome === 'blocked' && (counted || a.blockedWhen === 'after-allowance' || a.blockedWhen === null));
  // Where only the other Genre's articles were blocked, this one may have no Allowance.
  const hit = reached && mine.some(a => a.visits.some(v => v.outcome === 'blocked') && a.blockedWhen !== 'always') ? reached : undefined;
  // Articles read, not opened: one that was blocked for its own sake, or failed to load, wasn't read.
  const readTo = seq.filter(s => s.v.outcome === 'readable' && (!reached || s.v.position < reached.v.position)).length;
  // Pages that failed after the last good one may be an Allowance the Publication enforces some other way.
  const lost = opened.filter(({ v }) => v.outcome === 'unusable' && v.problem !== 'not-article' && v.position > Math.max(0, ...seq.map(s => s.v.position))).length;
  const allowance: GenreFinding['allowance'] = { free: null, atLeast: readTo, atMost: null, countedBy: null };
  if (hit) {
    const control = hit.a.visits.filter(v => v.condition === 'fresh' && v.order > hit.v.order && v.outcome !== 'unusable');
    // Some Paywalls appear once and then let the reader go on.
    const again = seq.filter(s => s.v.outcome === 'readable' && s.v.position > hit.v.position).length;
    // An article that may have been only a teaser may not have counted.
    const unclear = seq.filter(s => s.v.outcome === 'unclear' && s.v.position < hit.v.position).length;
    if (!again && unclear) allowance.atMost = readTo + unclear;
    else if (!again) allowance.free = readTo;
    allowance.countedBy = !control.length ? null : control.some(v => v.outcome !== 'blocked') ? 'browser' : 'server';
    trigger = { kind: 'allowance', detail: `blocked ${again ? 'at' : 'from'} article ${hit.v.position}${again ? `, but ${again} later one(s) in the same session were readable` : ''}${allowance.countedBy === 'browser' ? '; a new session reads it again' : ''}` };
  }
  return { allowance, trigger, lost, reached: !!reached, hit: !!hit };
}
