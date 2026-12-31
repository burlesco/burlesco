// Articles anyone can read.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { probe, together } from './support.ts';

describe('no Paywall', together, () => {
  for (const kind of ['open', 'short', 'open-banner', 'open-newsletter', 'open-consent', 'open-expander', 'open-ads', 'open-gaps', 'open-promos', 'open-mislabelled']) {
    test(kind, async () => {
      const news = await probe(kind);
      assert.equal(news.paywall, 'no', JSON.stringify(news));
      assert.equal(news.mix.open, news.articles, JSON.stringify(news));
      assert.equal(news.confidence, 'high');
    });
  }
});
