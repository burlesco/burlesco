// What two runs agree on. Where they differ the answer is inconclusive: one of
// them met something the other didn't, and nothing says which was right.
import { sizeOf, type GenreFinding, type PublicationFinding } from './findings.ts';
import type { Run } from './store.ts';
import { GENRES } from './types.ts';

export type RunFindings = Partial<Run> & { findings: PublicationFinding[] };
export type Agreement = {
  publication: string; genre: string; fields: Record<string, string>;
  /** Articles both runs judged, and the ones they judged differently. */
  shared: number; differ: { url: string; verdicts: [string, string] }[];
};

const list = (xs: string[]) => [...new Set(xs)].sort().join(', ') || '-';
/** What each run says, in words that can be compared. */
const FIELDS: Record<string, (g: GenreFinding) => string> = {
  Paywall: g => g.kind ? `${g.paywall}, ${g.kind}` : g.paywall,
  Trigger: g => list(g.triggers.map(t => t.kind)),
  Allowance: g => !g.triggers.some(t => t.kind === 'allowance') ? '-' : `${sizeOf(g.allowance)}${g.allowance.countedBy ? `, counted by the ${g.allowance.countedBy}` : ''}`,
  Appears: g => list(g.moments),
  Concealment: g => list(g.concealments),
  Releases: g => list(g.releases.filter(r => r.worked).map(r => r.name)),
  'Asks for': g => list(g.asks),
};
const settle = (a: string, b: string) => a === b ? a : `inconclusive (${a} / ${b})`;

export function compare(a: PublicationFinding, b: PublicationFinding): Agreement[] {
  return GENRES.flatMap(genre => {
    const [x, y] = [a, b].map(p => p.genres.find(g => g.genre === genre));
    if (!x && !y) return [];
    const pairs = a.articles.filter(p => p.genre === genre).flatMap(p => { const q = b.articles.find(q => q.url === p.url); return q ? [[p, q] as const] : []; });
    return [{
      publication: a.publication, genre,
      fields: Object.fromEntries(Object.entries(FIELDS).map(([name, say]) => [name, settle(x ? say(x) : 'not visited', y ? say(y) : 'not visited')])),
      shared: pairs.length, differ: pairs.filter(([p, q]) => p.verdict !== q.verdict).map(([p, q]) => ({ url: p.url, verdicts: [p.verdict, q.verdict] as [string, string] })),
    }];
  });
}

export function compareRuns(a: RunFindings, b: RunFindings): string {
  const both = a.findings.flatMap(p => { const q = b.findings.find(q => q.publication === p.publication); return q ? compare(p, q) : []; });
  const alone = [...a.findings, ...b.findings].map(p => p.publication).filter((n, _, all) => all.filter(m => m === n).length === 1);
  const out: string[] = [];
  for (const r of both) {
    out.push(`## ${r.publication}, ${r.genre}`, '', '| | |', '| --- | --- |', ...Object.entries(r.fields).map(([name, said]) => `| ${name} | ${said} |`),
      `| Same verdict | ${r.shared - r.differ.length} of ${r.shared} shared articles |`, '');
    for (const d of r.differ) out.push(`- inconclusive (${d.verdicts.join(' / ')}): ${d.url}`);
    if (r.differ.length) out.push('');
  }
  if (alone.length) out.push(`In one run only: ${alone.join(', ')}.`);
  if (a.address && a.address === b.address) out.push('Both runs came from the same IP address, so the first may have used up an Allowance the server counts.');
  return out.join('\n') + '\n';
}
