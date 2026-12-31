// Which visits to make, and in what order. After each stage the evidence so
// far decides what still needs answering.
import { analyseArticles } from './analyse.ts';
import type { Prober } from './browser.ts';
import { countedWith, isReader, isTurnedAway, mayBeCounted, type ArticleFinding } from './findings.ts';
import { GENRES, RELEASES, type Condition, type Genre, type Visit } from './types.ts';

export type Candidate = { url: string; genre: Genre };
export type Plan = {
  /** Articles per Genre opened by a first-time reader. */
  articles: number;
  /** Articles per Genre one reader opens in a row, to find an Allowance. */
  sequence: number;
  pauseMs: number;
};
/** A page that failed to load gets a second chance. */
const retried = async (visit: () => Promise<Visit>) => { const v = await visit(); return v.error ? visit() : v; };
export const DEFAULT_PLAN: Plan = { articles: 4, sequence: 8, pauseMs: 1500 };

export async function investigate(prober: Prober, candidates: Candidate[], plan: Plan, opts: { screenshots?: string; log?: (s: string) => void; keep?: (v: Visit) => void } = {}): Promise<Visit[]> {
  const visits: Visit[] = [];
  const log = opts.log ?? (() => {});
  const shot = () => opts.screenshots ? `${opts.screenshots}/${String(prober.order + 1).padStart(3, '0')}.png` : undefined;
  const keep = (v: Visit) => { visits.push(v); opts.keep?.(v); };
  const pause = () => new Promise(r => setTimeout(r, plan.pauseMs));
  const finding = (url: string): ArticleFinding | undefined => analyseArticles(visits).find(a => a.url === url);
  const say = (v: Visit) => { const f = finding(v.url)?.visits.find(x => x.id === v.id); log(`${v.id.padEnd(24)} ${v.position > 1 ? '#' + v.position : '  '} ${f?.outcome ?? '?'}  ${f?.reason ?? ''}  ${v.url.slice(0, 100)}`); return f; };
  const record = async (visit: () => Promise<Visit>) => { const v = await retried(visit); keep(v); const f = say(v); await pause(); return f; };
  const once = (c: Candidate, condition: Condition) => record(() => prober.once({ ...c, condition, screenshot: shot() }));
  const fresh = (c: Candidate) => once(c, 'fresh');

  for (const genre of GENRES) {
    const pool = candidates.filter(c => c.genre === genre);
    // 1. First-time readers. Pages that turn out not to be articles are replaced.
    let usable = 0, spent = 0;
    for (const c of pool) {
      if (usable >= plan.articles || spent >= plan.articles * 2) break;
      spent++;
      if ((await fresh(c))?.outcome !== 'unusable') usable++;
    }
    // 2. One reader opening articles in a row: those readable alone, then new ones.
    const openArticles = () => { const now = analyseArticles(visits); return pool.filter(c => now.find(a => a.url === c.url)?.blockedWhen === 'never'); };
    const unseen = () => pool.filter(c => !visits.some(v => v.url === c.url));
    // With nothing readable yet, look further before believing that every article is blocked.
    for (let extra = 0; usable && extra < plan.articles && !openArticles().length && unseen().length; extra++) await fresh(unseen()[0]);
    const readable = openArticles();
    const line = [...readable, ...unseen()].slice(0, plan.sequence);
    if (readable.length) {
      const reader = await prober.reader();
      let position = 0, blocks = 0;
      for (const c of line) {
        position++;
        const f = await record(() => reader.visit({ ...c, condition: 'sequence', position, screenshot: shot() }));
        // A new session settles whether the count or the article caused it.
        // An article never seen before may be cut so short that only the control tells.
        if (f?.outcome !== 'blocked' && f?.outcome !== 'unclear' && !(f && isTurnedAway(f))) continue;
        if ((await fresh(c))?.outcome === 'readable') { if (++blocks >= 2) break; continue; }
        // Not readable there either. If an article that was readable no longer is, the server is counting.
        if ((await fresh(readable[0]))?.outcome === 'blocked') break;
      }
      await reader.close();
    }
    // 3. If no new article opened after the first block, open others: one that
    // opens shows that the blocked ones are paid, not that a count ran out.
    for (let extra = 0; extra < 3 && mayBeCounted(genre, analyseArticles(visits)); extra++) {
      const scope = new Set(countedWith(genre, analyseArticles(visits)).map(a => a.genre));
      const next = candidates.find(c => scope.has(c.genre) && !visits.some(v => v.url === c.url));
      if (!next) break;
      await fresh(next);
    }
    // 4. See every article at least twice, and every block in two new sessions,
    // to catch Paywalls that come and go.
    const mine = () => analyseArticles(visits).filter(a => pool.some(c => c.url === a.url));
    if (mine().some(a => a.serverCounts)) { log('the server counts articles across sessions; stopping here for this Genre'); continue; }
    const seen = (a: ArticleFinding) => a.visits.filter(v => v.outcome !== 'unusable' && (a.blockedWhen === 'always' ? v.condition === 'fresh' : isReader(v))).length;
    for (const a of mine().filter(a => seen(a) === 1)) await fresh({ url: a.url, genre });
    // 5. Releases, wherever the text never arrived or may be only a teaser, plus one soft article for the record.
    const all = mine();
    const sample = all.find(a => a.blockedWhen === 'always' && !a.needsReleases);
    for (const a of all.filter(a => a.needsReleases || a === sample)) {
      for (const condition of RELEASES) {
        if (condition === 'block-third-party' && finding(a.url)?.verdict === 'soft') continue;
        await once({ url: a.url, genre }, condition);
      }
    }
  }
  return visits;
}
