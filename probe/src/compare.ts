// What two runs agree on. Where they differ the answer is inconclusive: one of
// them met something the other didn't, and nothing says which was right.
import type { GenreFinding, PublicationFinding } from './findings.ts';
import type { Run } from './store.ts';

export type RunFindings = Partial<Run> & { findings: PublicationFinding[] };
export type Agreement = {
  publication: string; genre: string;
  paywall: string; trigger: string; allowance: string;
  /** Articles both runs judged, and the ones they judged differently. */
  shared: number; differ: { url: string; verdicts: [string, string] }[];
};

const settle = (a: string, b: string) => a === b ? a : `inconclusive (${a} / ${b})`;
const paywall = (g?: GenreFinding) => !g ? 'not visited' : g.kind ? `${g.paywall}, ${g.kind}` : g.paywall;
const trigger = (g?: GenreFinding) => g?.triggers.map(t => t.kind).sort().join(', ') || '-';
const allowance = (g?: GenreFinding) => g?.allowance.free != null ? `${g.allowance.free} free` : g?.triggers.some(t => t.kind === 'allowance') ? 'size unknown' : '-';

export function compare(a: PublicationFinding, b: PublicationFinding): Agreement[] {
  return (['news', 'opinion'] as const).flatMap(genre => {
    const [x, y] = [a, b].map(p => p.genres.find(g => g.genre === genre));
    if (!x && !y) return [];
    const pairs = a.articles.filter(p => p.genre === genre).flatMap(p => { const q = b.articles.find(q => q.url === p.url); return q ? [[p, q] as const] : []; });
    return [{
      publication: a.publication, genre,
      paywall: settle(paywall(x), paywall(y)), trigger: settle(trigger(x), trigger(y)), allowance: settle(allowance(x), allowance(y)),
      shared: pairs.length, differ: pairs.filter(([p, q]) => p.verdict !== q.verdict).map(([p, q]) => ({ url: p.url, verdicts: [p.verdict, q.verdict] as [string, string] })),
    }];
  });
}

export function compareRuns(a: RunFindings, b: RunFindings): string {
  const both = a.findings.flatMap(p => { const q = b.findings.find(q => q.publication === p.publication); return q ? compare(p, q) : []; });
  const alone = [...a.findings, ...b.findings].map(p => p.publication).filter((n, _, all) => all.filter(m => m === n).length === 1);
  const out = ['| Publication | Genre | Paywall | Trigger | Allowance | Same verdict |', '| --- | --- | --- | --- | --- | --- |',
    ...both.map(r => `| ${r.publication} | ${r.genre} | ${r.paywall} | ${r.trigger} | ${r.allowance} | ${r.shared - r.differ.length} of ${r.shared} shared articles |`), ''];
  for (const r of both) for (const d of r.differ) out.push(`- inconclusive (${d.verdicts.join(' / ')}): ${d.url}`);
  if (alone.length) out.push(`- In one run only: ${alone.join(', ')}`);
  if (a.address && a.address === b.address) out.push('- Both runs came from the same IP address, so the first may have used up an Allowance the server counts.');
  return out.join('\n') + '\n';
}
