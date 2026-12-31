// Runs the whole probe, in Firefox, on one kind of Paywall from the local site.
import { analyse } from '../src/analyse.ts';
import { Prober } from '../src/browser.ts';
import { investigate } from '../src/experiment.ts';
import { serve } from './site.ts';

/** Each file runs this many browsers at once. */
export const together = { concurrency: 2, timeout: 600_000 };

export async function probe(kind: string) {
  const site = await serve();
  const prober = await Prober.launch({ timing: { settleMs: 2600, scrollSteps: 3, scrollPauseMs: 100 } });
  try {
    const candidates = [1, 2, 3, 4, 5, 6].map(i => ({ url: `${site.origin}/${kind}/noticia/${i}`, genre: 'news' as const }));
    const log = process.env.DEBUG ? console.log : undefined;
    const found = analyse(kind, await investigate(prober, candidates, { articles: 3, sequence: 5, pauseMs: 0 }, { log }));
    if (process.env.DEBUG) console.dir(found, { depth: 6 });
    return found.genres[0];
  } finally { await prober.close(); await site.close(); }
}
