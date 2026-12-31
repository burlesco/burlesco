import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleInData, readPage, runs, runSet, share, wordCount } from '../src/text.ts';
import { prose } from './publication.ts';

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
  assert.ok(share(paras, runSet(readPage(html).article)) > 0.95);
});

test('reads isAccessibleForFree however it is written', () => {
  const page = (v: string) => readPage(`<html><head><script type="application/ld+json">{"@graph":[{"@type":"NewsArticle","isAccessibleForFree":${v}}]}</script></head><body><p>x</p></body></html>`).free;
  assert.deepEqual(['true', '"False"', 'false', '"True"'].map(page), [true, false, false, true]);
  const tag = (t: string) => readPage(`<html><head>${t}</head><body><p>x</p></body></html>`).free;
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
  assert.deepEqual(readPage(page).body, ['O preço & a taxa “subiram” de novo hoje cedo.', 'Fim do texto por aqui mesmo.']);
});

test('ad code that quotes the article\'s address is not the article', () => {
  const anchors = new Set(runs('jogador recebe elogios do treinador após estreia'));
  const ad = '<div>x</div><script>var page = "https://j.com/noticia/jogador-recebe-elogios-do-treinador-apos-estreia"; if (a.b && c) { load the next banner for this page and count it again }</script>';
  assert.deepEqual(articleInData({ ad }, anchors), []);
  assert.deepEqual(articleInData({ ad: `frame.src = "https://ads.com/?u=/noticia/jogador-recebe-elogios-do-treinador-apos-estreia" || none of these words are prose` }, anchors), []);
});

test('prose with colons, quotes and semicolons is not taken for code', () => {
  const body = 'A bolsa caiu; resultado: demissões em massa. Para o ministro, "crise": "não existe", e a palavra "recessão": 3 vezes. O preço subiu (e muito) na capital.';
  const read = (articleBody: string) => readPage(`<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', articleBody })}</script></head><body><p>x</p></body></html>`).body.join(' ');
  assert.equal(read(body), body);
  // A body in one paragraph keeps its text when an ad call sits in the middle.
  assert.equal(read(`Primeira frase do texto. ads.queue_slot({"unit":"middle","sizes":[[1,1]]}); Segunda frase do texto.`), 'Primeira frase do texto. Segunda frase do texto.');
});

test('a list of latest news is a feed whatever language its keys are in', () => {
  const list = (key: string) => ({ noticias: ['a', 'b', 'c'].map(id => ({ [key]: `Título ${id}`, url: `/${id}`, resumo: prose(id, 1)[0] })) });
  for (const key of ['title', 'titulo', 'título', 'manchete', 'titular'])
    assert.equal(wordCount(articleInData(list(key), runSet(prose('a', 1)))), wordCount(prose('a', 1)), key);
});

test('long strings in page data are read quickly', () => {
  for (const junk of ['a'.repeat(200_000), '{a:'.repeat(60_000), ',a:'.repeat(60_000), 'a.b '.repeat(50_000), '"x" : '.repeat(30_000)]) {
    const started = performance.now();
    articleInData({ junk: `${prose('mine', 1)[0]} && ${junk}` }, runSet(prose('mine', 1)));
    assert.ok(performance.now() - started < 1500, `${junk.slice(0, 6)} took ${performance.now() - started} ms`);
  }
});

test('a feed whose items keep their headline and link a level down is still a feed', () => {
  const items = ['a', 'b', 'c'].map(id => ({ id, type: 'materia', content: { title: `Título ${id}`, summary: prose(id, 1)[0], url: `https://j.com/${id}` } }));
  assert.equal(wordCount(articleInData({ items }, runSet(prose('a', 1)))), wordCount(prose('a', 1)));
  // Photos among the paragraphs, with links and titles of their own, don't make the article a feed.
  const body = prose('mine', 6).map(content => ({ type: 'text', content }));
  const photo = (n: number) => ({ type: 'image', url: `/${n}.jpg`, title: `Foto ${n}` });
  assert.equal(wordCount(articleInData({ content_elements: [body[0], photo(1), ...body.slice(1), photo(2)] }, runSet(prose('mine', 1)))), wordCount(prose('mine', 6)));
});
