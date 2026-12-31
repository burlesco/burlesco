// Articles anyone can read.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { probe, together } from './support.ts';

describe('no Paywall', together, () => {
  for (const kind of ['open', 'open-newsletter', 'open-sign-up', 'open-sign-up-menu', 'open-consent', 'open-expander', 'open-expander-english', 'open-ads', 'open-gaps', 'open-promos']) {
    test(kind, async () => {
      const news = await probe(kind);
      assert.equal(news.paywall, 'no', JSON.stringify(news));
      assert.equal(news.mix.open, news.articles, JSON.stringify(news));
      assert.equal(news.confidence, 'high');
    });
  }
  // Short, or followed by a prompt, with no declared length: they may be teasers.
  for (const kind of ['short', 'open-prompt']) {
    test(`${kind}: open, with the doubt reported`, async () => {
      const news = await probe(kind);
      assert.equal(news.paywall, 'no', JSON.stringify(news));
      assert.equal(news.mix.open, news.articles, JSON.stringify(news));
      assert.equal(news.confidence, 'medium');
      assert.match(news.notes.join(), /may be teasers/);
    });
  }
  test('open-brief-prompt: the one short article read under the prompt is left open to doubt', async () => {
    const news = await probe('open-brief-prompt');
    assert.equal(news.paywall, 'no', JSON.stringify(news));
    assert.deepEqual([news.mix.open, news.mix.inconclusive], [4, 1], JSON.stringify(news));
    assert.equal(news.confidence, 'medium');
  });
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
