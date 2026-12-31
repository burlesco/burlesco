// Verdicts from made-up visits, for evidence that is hard to stage in a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse } from '../src/analyse.ts';
import { RELEASES, type BlockState, type Condition, type Prompt, type Visit } from '../src/types.ts';
import { prose } from './site.ts';

type Made = {
  /** Paragraphs in the document the server sent. */
  sent: string[];
  /** Paragraphs in front of the reader; everything sent, unless told otherwise. */
  shown?: string[]; hiddenAs?: BlockState;
  prompt?: boolean; ld?: Record<string, unknown>; condition?: Condition; finalUrl?: string;
};
const OFFER: Omit<Prompt, 'y'> = { text: 'Assine agora por R$ 1,90 e leia todo o conteúdo exclusivo para assinantes', selector: 'section', overlay: false, area: 300_000 };
let order = 0;
function visit(n: number, { sent, shown = sent, hiddenAs, prompt = false, ld, condition = 'fresh', finalUrl }: Made): Visit {
  const url = `https://jornal.com.br/politica/${n}`;
  const html = `<html><head><title>Título ${n}</title><meta property="og:type" content="article"><script type="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', headline: `Título ${n}`, ...ld })}</script></head><body><article>${sent.map(p => `<p>${p}</p>`).join('')}</article></body></html>`;
  const blocks = sent.flatMap((text, i) => shown.includes(text) ? [{ text, state: 'visible' as const, y: 200 + i * 100 }] : hiddenAs ? [{ text, state: hiddenAs, y: 200 + i * 100 }] : []);
  return {
    id: `${String(++order).padStart(3, '0')}-${condition}`, url, genre: 'news', condition, position: 1, order, at: '', ms: 1, error: null, status: 200, finalUrl: finalUrl ?? url,
    capture: { url, title: `Título ${n}`, links: 40, bodyChars: 9000, viewport: 900, blocks, prompts: prompt ? [{ ...OFFER, y: 300 + shown.length * 100 }] : [], overlays: [] },
    scrollLocked: false, samples: [{ t: 0, phase: 'load', words: 100, overlay: false, lock: false }], actions: [], hosts: [], paywallRequests: [], blocked: [], storageKeys: [], documentHtml: html, renderedHtml: html, data: [], screenshot: null,
  };
}
/** Four articles, each visited twice as a new reader and once with every Release. */
const judge = (make: (n: number, condition: Condition, again: boolean) => Made) => analyse('jornal', [1, 2, 3, 4].flatMap(n =>
  (['fresh', 'fresh', ...RELEASES] as const).map((condition, i) => visit(n, { condition, ...make(n, condition, i === 1) }))));
const text = (n: number, paragraphs: number) => prose(`artigo ${n}`, paragraphs);

test('a long teaser with an offer after it is not an open article', () => {
  for (const paragraphs of [5, 6, 8]) {
    const f = judge(n => ({ sent: text(n, paragraphs), prompt: true }));
    assert.equal(f.paywall, 'unknown', JSON.stringify(f.genres));
    assert.ok(f.articles.every(a => a.verdict === 'inconclusive'));
  }
});

test('the same offer under a teaser, once a declared length shows text is missing, is a Hard paywall', () => {
  const f = judge(n => ({ sent: text(n, 5), prompt: true, ld: { wordCount: 900 } }));
  assert.equal(f.genres[0].kind, 'hard', JSON.stringify(f.genres));
});

test('a whole article declared as paid, with an offer below it, is not a Hard paywall', () => {
  for (const ld of [{ isAccessibleForFree: false }, { isAccessibleForFree: false, wordCount: 900 }]) {
    const f = judge(n => ({ sent: text(n, 20), prompt: true, ld }));
    assert.equal(f.paywall, 'no', JSON.stringify(f.genres));
    assert.notEqual(f.genres[0].confidence, 'high');
  }
});

test('complete briefs with an offer below them are inconclusive, unless their length is declared', () => {
  const brief = (ld?: Record<string, unknown>) => judge(n => ({ sent: text(n, 3), prompt: true, ld }));
  assert.equal(brief().paywall, 'unknown');
  assert.equal(brief({ wordCount: 135 }).paywall, 'no');
});

test('a teaser whose offer failed to appear once is not an open article', () => {
  for (const ld of [undefined, { isAccessibleForFree: false }]) for (const paragraphs of [2, 3]) {
    const f = judge((n, _c, again) => ({ sent: text(n, paragraphs), prompt: !again, ld }));
    assert.notEqual(f.paywall, 'no', JSON.stringify(f.genres));
    assert.ok(f.articles.every(a => a.verdict === 'inconclusive'), JSON.stringify(f.articles[0].why));
  }
});

test('Hard judged from a very short text alone is not reported with high confidence', () => {
  const f = judge(n => ({ sent: text(n, 1), prompt: true, ld: { isAccessibleForFree: false } }));
  assert.equal(f.genres[0].kind, 'hard');
  assert.equal(f.genres[0].confidence, 'medium');
  assert.match(f.genres[0].notes.join(), /declared as paid/);
});

test('an offer covering 200 to 500 words of unknown length may cover only a teaser', () => {
  const f = judge(n => ({ sent: text(n, 6), shown: [], hiddenAs: 'covered', prompt: true }));
  assert.ok(f.articles.every(a => a.verdict === 'inconclusive'), JSON.stringify(f.articles[0]));
});

test('text sent past the point where the reader is stopped makes a Soft paywall', () => {
  const f = judge(n => ({ sent: text(n, 6), shown: text(n, 1), hiddenAs: 'hidden', prompt: true }));
  assert.equal(f.genres[0].kind, 'soft', JSON.stringify(f.genres));
});

test('an article that moved to another host is judged, and the move is reported', () => {
  const f = judge(n => ({ sent: text(n, 14), finalUrl: `https://www.novojornal.com/politica/${n}` }));
  assert.equal(f.paywall, 'no');
  assert.deepEqual(f.movedTo, ['www.novojornal.com']);
  const login = judge(n => ({ sent: text(n, 14), finalUrl: `https://conta.jornal.com.br/entrar` }));
  assert.equal(login.paywall, 'unknown');
});
