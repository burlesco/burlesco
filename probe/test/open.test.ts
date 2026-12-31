// Articles anyone can read, and pages that prove nothing.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { probe, together } from './support.ts';

describe('no Paywall', together, () => {
  for (const kind of ['open', 'short', 'open-banner', 'open-newsletter', 'open-consent', 'open-expander', 'open-ads', 'open-gaps', 'open-promos']) {
    test(kind, async () => {
      const news = await probe(kind);
      assert.equal(news.paywall, 'no', JSON.stringify(news));
      assert.equal(news.mix.open, news.articles, JSON.stringify(news));
      assert.equal(news.confidence, 'high');
    });
  }
  for (const kind of ['stuck-consent', 'bot', 'brief']) {
    test(`${kind} is inconclusive`, async () => {
      const news = await probe(kind);
      assert.equal(news.paywall, 'unknown', JSON.stringify(news));
      assert.equal(news.mix.inconclusive, news.articles, JSON.stringify(news));
    });
  }
});
