// Hard Paywalls, and what makes a Paywall apply.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { probe, together } from './support.ts';

describe('hard', together, () => {
  for (const [kind, asks] of [['hard', 'subscription'], ['hard-overlaid', 'subscription'], ['hard-register', 'registration']]) {
    test(kind, async () => {
      const news = await probe(kind);
      const all = JSON.stringify(news);
      assert.equal(news.kind, 'hard', all);
      assert.equal(news.triggers[0]?.kind, 'every-article', all);
      assert.deepEqual(news.moments, ['server'], all);
      assert.deepEqual(news.asks, [asks], all);
      assert.ok(news.releases.every(r => r.worked === 0), all);
    });
  }
});

describe('triggers', together, () => {
  for (const kind of ['allowance-cookie', 'allowance-storage', 'allowance-server']) {
    test(`${kind}: three free articles`, async () => {
      const news = await probe(kind);
      const all = JSON.stringify(news);
      assert.equal(news.kind, 'soft', all);
      assert.deepEqual(news.triggers.map(x => x.kind), ['allowance'], all);
      assert.equal(news.allowance.free, 3, all);
      assert.equal(news.allowance.countedBy, 'browser', all);
      assert.ok(news.releases.find(r => r.name === 'clear-storage')?.worked, all);
    });
  }
  test('allowance-ip: a new session does not reset the count', async () => {
    const news = await probe('allowance-ip');
    const all = JSON.stringify(news);
    assert.equal(news.paywall, 'yes', all);
    assert.equal(news.allowance.countedBy, 'server', all);
    assert.ok(!news.releases.some(r => r.name === 'clear-storage' && r.worked), all);
  });
  test('allowance-once: no size is claimed for an Allowance that lets the reader go on', async () => {
    const news = await probe('allowance-once');
    const all = JSON.stringify(news);
    assert.deepEqual(news.triggers.map(t => t.kind), ['allowance'], all);
    assert.equal(news.allowance.free, null, all);
    assert.match(news.triggers[0].detail, /^blocked at article 3, but/, all);
  });
  test('allowance-spent: an Allowance used up before the run is not "every article"', async () => {
    const news = await probe('allowance-spent');
    const all = JSON.stringify(news);
    assert.equal(news.kind, 'soft', all);
    assert.deepEqual(news.triggers.map(t => t.kind), ['allowance'], all);
    assert.equal(news.confidence, 'medium', all);
  });
  test('mixed: only the articles declared as paid', async () => {
    const news = await probe('mixed');
    const all = JSON.stringify(news);
    assert.equal(news.kind, 'soft', all);
    assert.equal(news.triggers[0]?.kind, 'selected-articles', all);
    assert.match(news.triggers[0].detail, /declared as paid/);
  });
});
