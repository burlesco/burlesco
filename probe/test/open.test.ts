// Articles anyone can read.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { probe, together } from './support.ts';

describe('no Paywall', together, () => {
  for (const kind of ['open', 'short', 'open-banner', 'open-newsletter', 'open-consent', 'open-expander', 'open-ads', 'open-gaps', 'open-promos', 'open-brief-banner']) {
    test(kind, async () => {
      const news = await probe(kind);
      assert.equal(news.paywall, 'no', JSON.stringify(news));
      assert.equal(news.mix.open, news.articles, JSON.stringify(news));
      assert.equal(news.confidence, 'high');
    });
  }
  for (const kind of ['open-mislabelled', 'open-paid-offer']) {
    test(`${kind}: declared as paid but readable, so open, with the doubt reported`, async () => {
      const news = await probe(kind);
      assert.equal(news.paywall, 'no', JSON.stringify(news));
      assert.equal(news.mix.open, news.articles, JSON.stringify(news));
      assert.equal(news.confidence, 'medium');
      assert.match(news.notes.join(), /Allowance larger than the 5 article/);
    });
  }
});
