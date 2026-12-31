import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleInData, readPage, runs, runSet, share, wordCount } from '../src/text.ts';
import { prose } from './site.ts';

test('share does not depend on how paragraphs are split', () => {
  const [a, b] = prose('x', 2);
  const parts = a.split(' ');
  assert.equal(share([a], runSet([a])), 1);
  assert.ok(share([a], runSet([parts.slice(0, 20).join(' '), parts.slice(17).join(' ')])) > 0.95);
  assert.ok(share([a], runSet([b])) < 0.1);
});

test('finds article text a Paywall hides in the document', () => {
  const paras = prose('hidden', 10);
  const html = `<html><body><article>${paras.map((p, i) => `<p${i ? ' style="display:none"' : ''}>${p}</p>`).join('')}</article></body></html>`;
  assert.ok(share(paras, runSet(readPage(html, 'https://j.com/a').article)) > 0.95);
});

test('reads isAccessibleForFree however it is written', () => {
  const page = (v: string) => readPage(`<html><head><script type="application/ld+json">{"@graph":[{"@type":"NewsArticle","isAccessibleForFree":${v}}]}</script></head><body><p>x</p></body></html>`, 'https://j.com/a').free;
  assert.deepEqual(['true', '"False"', 'false', '"True"'].map(page), [true, false, false, true]);
  const tag = (t: string) => readPage(`<html><head>${t}</head><body><p>x</p></body></html>`, 'https://j.com/a').free;
  assert.equal(tag('<meta itemprop="isAccessibleForFree" content="false">'), false);
  assert.equal(tag('<meta property="article:content_tier" content="locked">'), false);
  assert.equal(tag('<meta property="article:content_tier" content="metered">'), null);
});

test('a list of related stories is not the article', () => {
  const mine = prose('mine', 3);
  const story = (id: string, text: string) => ({ headline: { text: `Título ${id}` }, support_line: { text }, links: { canonical: `/${id}` }, published_timestamp: '1' });
  const got = articleInData({ contents: [story('a', mine[0]), story('b', prose('b', 1)[0]), story('c', prose('c', 1)[0])] }, runSet([mine[0]]));
  assert.equal(wordCount(got), wordCount([mine[0]]));
});

test('takes one article out of page data, not the feed around it', () => {
  const mine = prose('mine', 8);
  const other = (i: number) => ({ title: `Outra ${i}`, url: `/o/${i}`, body: prose(`other${i}`, 8).join('\n') });
  const data = { feed: [{ title: 'Minha', url: '/m', body: mine.join('\n') }, other(1), other(2)] };
  const got = articleInData(data, runSet([mine[0]]));
  assert.equal(wordCount(got), wordCount(mine));
});

test('metadata text loses its markup, its entities and any ad code', () => {
  const body = '<p>O pre\u00e7o &amp; a taxa &#8220;subiram&#8221; de novo &#99999999; hoje cedo.</p>ads.queue_slot({"unit":"middle","sizes":[[1,1]]})<p>Fim do texto por aqui mesmo.</p>';
  const page = `<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', articleBody: body })}</script></head><body><p>x</p></body></html>`;
  assert.deepEqual(readPage(page, 'https://j.com/a').body, ['O preço & a taxa “subiram” de novo hoje cedo.', 'Fim do texto por aqui mesmo.']);
});

test('ad code that quotes the article\'s address is not the article', () => {
  const anchors = new Set(runs('jogador recebe elogios do treinador após estreia'));
  const ad = '<div>x</div><script>var page = "https://j.com/noticia/jogador-recebe-elogios-do-treinador-apos-estreia"; if (a.b && c) { load the next banner for this page and count it again }</script>';
  assert.deepEqual(articleInData({ ad }, anchors), []);
  assert.deepEqual(articleInData({ ad: `frame.src = "https://ads.com/?u=/noticia/jogador-recebe-elogios-do-treinador-apos-estreia" || none of these words are prose` }, anchors), []);
});
