// Pages that prove nothing.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { probe, together } from './support.ts';

describe('inconclusive', together, () => {
  for (const kind of ['stuck-consent', 'stuck-sign-up', 'bot', 'brief', 'brief-offer', 'teaser-long', 'brief-unclear', 'teaser-unmarked']) {
    test(kind, async () => {
      const news = await probe(kind);
      assert.equal(news.paywall, 'unknown', JSON.stringify(news));
      assert.equal(news.mix.inconclusive, news.articles, JSON.stringify(news));
    });
  }
});
