// Text removed, never shown, or held back by the server.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { probe, together } from './support.ts';

type Want = { concealment: string | null; moment: string; release?: string };
const cases: [string, Want][] = [
  ['removal', { concealment: 'removal', moment: 'load', release: 'read-html' }],
  ['removal-stray', { concealment: 'removal', moment: 'load', release: 'read-html' }],
  ['delay', { concealment: 'removal', moment: 'delay' }],
  ['scroll', { concealment: 'removal', moment: 'scroll' }],
  ['unrendered', { concealment: 'unrendered', moment: 'load' }],
  ['vendor', { concealment: 'removal', moment: 'load', release: 'block-vendor' }],
  ['brief-overlaid', { concealment: 'removal', moment: 'load', release: 'block-vendor' }],
  ['referer', { concealment: null, moment: 'server', release: 'referer-google' }],
  ['googlebot', { concealment: null, moment: 'server', release: 'ua-googlebot' }],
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
      if (want.release) assert.ok(news.releases.find(r => r.name === want.release)?.worked, all);
    });
  }
});
