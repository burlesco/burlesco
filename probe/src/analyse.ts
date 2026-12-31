// Turns evidence into findings. Pure: no browser, no network, no clock.
//
// Every judgement is a comparison between visits to the same article, against
// one reference text: the fullest copy of the article any visit received.
import { lastFreeVisit, overall, type ArticleFinding, type PublicationFinding } from './findings.ts';
import { judgeArticle } from './judge-article.ts';
import { judgeGenre, SPENT } from './judge-genre.ts';
import { promotions, unusable } from './judge-visit.ts';
import { furniture, read, referenceFor } from './reference.ts';
import type { Visit } from './types.ts';

export function analyseArticles(visits: Visit[]): ArticleFinding[] {
  const byUrl = Map.groupBy(visits.map(read), r => r.visit.url);
  const common = furniture([...byUrl.values()].flat().filter(r => !unusable(r.visit)));
  const promos = new Set<string>();
  for (const reads of byUrl.values()) {
    const ref = referenceFor(reads.filter(r => !unusable(r.visit)), common);
    for (const r of reads) for (const p of promotions(r, ref)) promos.add(p);
  }
  return [...byUrl.values()].map(reads => judgeArticle(reads, common, promos));
}

export function analyse(publication: string, visits: Visit[]): PublicationFinding {
  const articles = analyseArticles(visits);
  const doubt = (a: ArticleFinding, why: string) => Object.assign(a, { verdict: 'inconclusive', why: [why] });
  // With the server's count used up, "no Release worked" says nothing about the article.
  for (const mine of Object.values(Object.groupBy(articles, a => a.genre))) {
    if (!mine.some(a => a.serverCounts)) continue;
    const lastFree = lastFreeVisit(mine);
    for (const a of mine) if (a.verdict === 'hard' && a.visits.every(v => v.order > lastFree)) doubt(a, 'only visited after the server\'s count ran out');
  }
  for (const a of articles) if (a.verdict === 'hard' && a.blockedWhen === 'always' && SPENT.test(a.promptText ?? '')) doubt(a, 'the prompt says the Allowance was already used up');
  const genres = (['news', 'opinion'] as const).filter(g => articles.some(a => a.genre === g)).map(g => judgeGenre(g, articles));
  const unique = (xs: string[]) => [...new Set(xs)];
  return { publication, paywall: overall(genres), movedTo: unique(articles.flatMap(a => a.movedTo ?? [])), vendors: unique(articles.flatMap(a => a.vendors)), genres, articles };
}
