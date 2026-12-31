import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareRuns } from '../src/compare.ts';
import type { ArticleFinding, GenreFinding, PublicationFinding } from '../src/findings.ts';

const run = (kind: 'soft' | 'hard' | null, verdicts: string[], concealments: string[] = []): PublicationFinding => ({
  publication: 'jornal', paywall: kind ? 'yes' : 'no', movedTo: [], vendors: [],
  genres: [{ genre: 'news', paywall: kind ? 'yes' : 'no', kind, triggers: [], allowance: { free: null, atLeast: 0, atMost: null, countedBy: null }, moments: [], releases: [], asks: [], concealments } as unknown as GenreFinding],
  articles: verdicts.map((verdict, i) => ({ url: `https://jornal.com.br/${i}`, genre: 'news', verdict }) as ArticleFinding),
});

test('what two runs agree on stands', () => {
  const text = compareRuns({ address: null, findings: [run('soft', ['soft', 'open'])] }, { address: null, findings: [run('soft', ['soft', 'open'])] });
  assert.match(text, /jornal, news[\s\S]*\| Paywall \| yes, soft \|[\s\S]*2 of 2 shared/);
  assert.doesNotMatch(text, /inconclusive/);
});

test('what two runs disagree on is inconclusive', () => {
  const text = compareRuns({ address: '192.0.2.1', findings: [run('hard', ['hard', 'open'])] }, { address: '192.0.2.1', findings: [run(null, ['open', 'open'])] });
  assert.match(text, /inconclusive \(yes, hard \/ no\)/);
  assert.match(text, /- inconclusive \(hard \/ open\): https:\/\/jornal\.com\.br\/0/);
  assert.match(text, /same IP address/);
});

test('runs that name different concealments do not agree', () => {
  const text = compareRuns({ address: null, findings: [run('soft', ['soft'], ['removal'])] }, { address: null, findings: [run('soft', ['soft'], ['overlay (covered)'])] });
  assert.match(text, /\| Concealment \| inconclusive \(removal \/ overlay \(covered\)\)/);
});
