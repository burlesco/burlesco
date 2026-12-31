import { test } from 'node:test';
import assert from 'node:assert/strict';
import { discover, looksLikeArticle } from '../src/discover.ts';
import { genreOf, namesOpinion } from '../src/genre.ts';

const web = (pages: Record<string, string>) => async (url: string) => url in pages ? { text: pages[url], url } : null;
const entry = (loc: string, date: string) => `<url><loc>${loc}</loc><news:news><news:publication_date>${date}</news:publication_date></news:news></url>`;

test('reads the news sitemap named in robots.txt, newest first', async () => {
  const { articles } = await discover('https://www.jornal.com.br/', 1, web({
    'https://www.jornal.com.br/robots.txt': 'Sitemap: https://www.jornal.com.br/index.xml',
    'https://www.jornal.com.br/index.xml': '<sitemapindex><sitemap><loc>https://www.jornal.com.br/news.xml</loc></sitemap></sitemapindex>',
    'https://www.jornal.com.br/news.xml': entry('https://www.jornal.com.br/opiniao/uma-coluna-sobre-juros', '2026-12-01') + entry('https://www.jornal.com.br/politica/camara-aprova-novo-texto', '2026-12-02'),
  }));
  assert.deepEqual(articles.map(a => a.genre), ['news', 'opinion']);
});

test('falls back to homepage links and the opinion section', async () => {
  const { articles } = await discover('https://www.jornal.com.br/', 1, web({
    'https://www.jornal.com.br/': '<a href="/politica/camara-aprova-novo-texto">x</a><a href="/opiniao/">Opinião</a><a href="https://outro.com/uma-noticia-de-fora-daqui">y</a><a href="https://outrojornal.com.br/uma-noticia-de-fora-daqui">y</a>',
    'https://www.jornal.com.br/opiniao/': '<a href="/opiniao/uma-coluna-sobre-juros">z</a>',
  }));
  assert.deepEqual(articles.map(a => new URL(a.url).pathname).sort(), ['/opiniao/uma-coluna-sobre-juros', '/politica/camara-aprova-novo-texto']);
});

test('skips a feed that stopped years ago, and one section does not fill the sample', async () => {
  const item = (path: string, date: string) => `<item><link>https://www.jornal.com.br${path}</link><pubDate>${date}</pubDate></item>`;
  const { articles } = await discover('https://www.jornal.com.br/', 3, web({
    'https://www.jornal.com.br/': '<link type="application/rss+xml" href="/rss"><a href="/politica/camara-aprova-novo-texto">x</a><a href="/politica/senado-rejeita-novo-texto">x</a><a href="/economia/juros-sobem-de-novo-hoje">x</a>',
    'https://www.jornal.com.br/rss': item('/cidade/um-texto-muito-antigo', 'Wed, 30 Sep 2015 06:09:54 +0000'),
  }), Date.parse('2026-12-30'));
  assert.deepEqual(articles.map(a => new URL(a.url).pathname), ['/politica/camara-aprova-novo-texto', '/economia/juros-sobem-de-novo-hoje', '/cidade/um-texto-muito-antigo', '/politica/senado-rejeita-novo-texto']);
});

test('sections, stories and galleries are not articles', () => {
  for (const path of ['/politica/', '/webstories/politica/2026/10/quem-foi-fulano-de-tal/', '/videos/veja-o-gol-da-final', '/politica/blog-do-fulano/'])
    assert.equal(looksLikeArticle('https://j.com' + path), false, path);
  assert.equal(looksLikeArticle('https://j.com/politica/2026/10/texto.shtml'), true);
  for (const path of ['colunas/fulano/2026/10/texto.shtml', 'blog-do-fulano/um-dois-tres', 'opiniao-e-analise/artigos/um-dois-tres', 'columnistas/fulano/uno-dos-tres']) assert.equal(genreOf(`https://j.com/${path}`), 'opinion', path);
  for (const path of ['artigo/economia-cresce-de-novo', 'economia/colunas-de-som-ficam-mais-caras', 'cidade/blogs-ajudam-a-achar-emprego']) assert.equal(genreOf(`https://j.com/${path}`), 'news', path);
  assert.equal(genreOf('https://blogs.j.com/fulano/um-dois-tres'), 'opinion');
  for (const name of ['Opinião', 'OpinionNewsArticle', 'Colunistas', 'Columnists', 'Ponto de vista', 'Crônicas']) assert.ok(namesOpinion(name), name);
  for (const name of ['Economia', 'NewsArticle', 'Editoria de Cidades', 'Doenças crônicas', 'Coluna vertebral']) assert.ok(!namesOpinion(name), name);
});

test('a Publication whose homepage redirects is followed to its new address', async () => {
  const get = async (url: string) => url === 'https://www.jornal.com.br/' ? { text: '<a href="/politica/camara-aprova-novo-texto">x</a>', url: 'https://novojornal.net/' } : null;
  const { articles, movedTo } = await discover('https://www.jornal.com.br/', 1, get);
  assert.deepEqual(articles.map(a => a.url), ['https://novojornal.net/politica/camara-aprova-novo-texto']);
  assert.equal(movedTo, 'novojornal.net');
});

test('one article linked in several ways is visited once', async () => {
  const at = '/politica/um-dois-tres-quatro';
  const pages: Record<string, string> = { 'https://j.com/': `<link rel="alternate" type="application/rss+xml" href="/feed"><a href="${at}">x</a><a href="${at}?utm_source=home">x</a><a href="${at}/">x</a>`, 'https://j.com/feed': `<item><link>https://j.com${at}?utm_source=rss</link></item>` };
  const { articles } = await discover('https://j.com/', 12, async url => pages[url] ? { text: pages[url], url } : null);
  assert.deepEqual(articles.map(a => a.url), [`https://j.com${at}`]);
});
