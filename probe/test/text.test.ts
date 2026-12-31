import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleInData, readPage, runSet, share, wordCount } from '../src/text.ts';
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
