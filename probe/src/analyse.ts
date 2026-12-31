// Turns evidence into findings. Pure: no browser, no network, no clock.
//
// Every judgement is a comparison between visits to the same article, against
// one reference text: the fullest copy of the article any visit received.
import { isSpent, isFirstVisit, lastFreeVisit, mayBeCounted, overall, type ArticleFinding, type PublicationFinding } from './findings.ts';
import { judgeArticle } from './judge-article.ts';
import { judgeGenre } from './judge-genre.ts';
import { promotions, unusable } from './judge-visit.ts';
import { furniture, read, referenceFor } from './reference.ts';
import { GENRES, type Visit } from './types.ts';

export function analyseArticles(visits: Visit[]): ArticleFinding[] {
  const byUrl = Map.groupBy(visits.map(read), r => r.visit.url);
  const common = furniture([...byUrl.values()].flat().filter(r => !unusable(r.visit)));
  const promos = new Set<string>();
  for (const reads of byUrl.values()) {
    const ref = referenceFor(reads.filter(r => !unusable(r.visit)), common);
    for (const r of reads) for (const p of promotions(r, ref)) promos.add(p);
  }
  const articles = [...byUrl.values()].map(reads => judgeArticle(reads, common, promos));
  for (const mine of Object.values(Object.groupBy(articles, a => a.genre))) checkCounts(mine);
  return articles;
}

/** A server that counts lets no new session read anything once it has started to block. */
function checkCounts(mine: ArticleFinding[]) {
  const lastFree = lastFreeVisit(mine);
  for (const a of mine) {
    if (!a.serverCounts || a.visits.every(v => !isFirstVisit(v) || v.outcome !== 'blocked' || v.order > lastFree)) continue;
    Object.assign(a, { serverCounts: false, blockedWhen: 'varies', releases: a.releases.filter(r => r.name !== 'clear-storage') });
    a.why.unshift('blocked in some first visits only');
  }
}

/** `movedTo` is where the homepage redirected, which the visits themselves don't show. */
export function analyse(publication: string, visits: Visit[], movedTo: string | null = null): PublicationFinding {
  const articles = analyseArticles(visits);
  const doubt = (a: ArticleFinding, why: string) => Object.assign(a, { verdict: 'inconclusive', why: [why] });
  // With the server's count used up, "no Release worked" says nothing about the article.
  // One count can cover both Genres.
  if (articles.some(a => a.serverCounts)) for (const mine of Object.values(Object.groupBy(articles, a => a.genre))) {
    const lastFree = lastFreeVisit(mine.some(a => a.serverCounts) ? mine : articles);
    for (const a of mine) if (a.verdict === 'hard' && a.visits.every(v => v.order > lastFree)) doubt(a, 'only visited after the server\'s count ran out');
  }
  for (const genre of GENRES) if (mayBeCounted(genre, articles)) for (const a of articles) if (a.genre === genre && a.verdict === 'hard') doubt(a, 'an Allowance counted by the server may have run out before it');
  for (const a of articles) if (a.verdict === 'hard' && isSpent(a)) doubt(a, 'the prompt says the Allowance was already used up');
  const genres = GENRES.filter(g => articles.some(a => a.genre === g)).map(g => judgeGenre(g, articles));
  const unique = (xs: string[]) => [...new Set(xs)];
  return { publication, paywall: overall(genres), movedTo: unique([movedTo, ...articles.map(a => a.movedTo)].filter(h => h !== null)), vendors: unique(articles.flatMap(a => a.vendors)), genres, articles };
}
