// Text on the page that the reader is kept from.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { probe, together } from './support.ts';

type Want = { concealment: string | null; moment: string; release?: string };
const cases: [string, Want][] = [
  ['modal', { concealment: 'overlay (covered)', moment: 'load' }],
  ['modal-lock', { concealment: 'overlay (covered, locked)', moment: 'load' }],
  ['blur', { concealment: 'overlay (blurred)', moment: 'load' }],
  ['clip', { concealment: 'overlay (clipped)', moment: 'load' }],
  ['fade', { concealment: 'overlay (faded)', moment: 'load' }],
  ['hide', { concealment: 'overlay (hidden)', moment: 'load' }],
  ['promo-on-top', { concealment: 'overlay (hidden)', moment: 'load' }],
];

describe('soft on every article', together, () => {
  for (const [kind, want] of cases) {
    test(kind, async () => {
      const news = await probe(kind);
      const all = JSON.stringify(news);
      assert.equal(news.kind, 'soft', all);
      assert.equal(news.triggers[0]?.kind, 'every-article', all);
      assert.deepEqual(news.moments, [want.moment], all);
      assert.deepEqual(news.concealments, want.concealment ? [want.concealment] : [], all);
      assert.deepEqual(news.asks, ['subscription'], all);
      assert.match(news.promptText ?? '', /^Continue lendo/, all);
      if (want.release) assert.ok(news.releases.find(r => r.name === want.release)?.worked, all);
    });
  }
});
