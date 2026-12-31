// Runs the whole probe, in Firefox, on one kind of Paywall from the local Publication.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { analyse } from '../src/analyse.ts';
import { Prober } from '../src/browser.ts';
import { investigate } from '../src/experiment.ts';
import { serve } from './publication.ts';

/** Each file runs this many browsers at once. */
export const together = { concurrency: 2, timeout: 600_000 };

export async function probe(kind: string) {
  const local = await serve();
  let prober: Prober | undefined;
  try {
    prober = await Prober.launch({ timing: { settleMs: 2600, scrollSteps: 3, scrollPauseMs: 100 } });
    const candidates = [1, 2, 3, 4, 5, 6].map(i => ({ url: `${local.origin}/${kind}/noticia/${i}`, genre: 'news' as const }));
    const log = process.env.DEBUG ? console.log : undefined;
    const found = analyse(kind, await investigate(prober, candidates, { articles: 3, sequence: 5, pauseMs: 0 }, { log }));
    if (process.env.DEBUG) console.dir(found, { depth: 6 });
    return found.genres[0];
  } finally { await prober?.close(); await local.close(); }
}

export type Want = { concealment: string | null; moment: string; release?: string };
/** Paywalls that apply to every article and can be got past. */
export function softOnEveryArticle(cases: [string, Want][]) {
  describe('soft on every article', together, () => {
    for (const [kind, want] of cases) {
      test(kind, async () => {
        const news = await probe(kind);
        const all = JSON.stringify(news);
        assert.equal(news.kind, 'soft', all);
        assert.equal(news.triggers[0]?.kind, 'every-article', all);
        assert.deepEqual(news.moments, [want.moment], all);
        assert.deepEqual(news.concealments, want.concealment ? [want.concealment] : [], all);
        assert.match(news.promptText ?? '', /^Continue lendo/, all);
        assert.deepEqual(news.asks, ['subscription'], all);
        if (want.release) assert.ok(news.releases.find(r => r.name === want.release)?.worked, all);
      });
    }
  });
}
