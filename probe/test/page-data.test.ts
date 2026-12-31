import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleInData, readPage, runSet, wordCount } from '../src/text.ts';
import { prose } from './publication.ts';

const mine = prose('mine', 10);
/** Words of the article found in a page that shows only its first paragraph. */
const found = (scripts: string) => {
  const page = readPage(`<html><body><article><p>${mine[0]}</p></article>${scripts}</body></html>`);
  return Math.max(0, ...page.embedded.map(v => wordCount(articleInData(v, runSet([mine[0]])))));
};
const elements = mine.map(content => ({ type: 'text', content }));

test('reads the article from a script that sets several things', () => {
  const data = JSON.stringify({ headline: 'Minha', content_elements: elements });
  assert.equal(found(`<script>window.Fusion=window.Fusion||{};Fusion.arcSite="jornal";Fusion.globalContent=${data};Fusion.tree={"a":{}};if(a&&b){c()}</script>`), wordCount(mine));
  assert.equal(found(`<script>window.__STATE__ = ${data}</script>`), wordCount(mine));
});

test('reads the article from a list that is the whole of a script, as Nuxt sends it', () => {
  assert.equal(found(`<script type="application/json" id="__NUXT_DATA__">${JSON.stringify([{ title: 1, body: 2 }, 'Minha', ...mine])}</script>`), wordCount(mine));
});

test('reads the article from the rows Next.js sends, cut at any point', () => {
  const rows = `0:["$","html",null,{"lang":"pt"}]\n5:["$","div",null,{"children":${JSON.stringify(mine.map(children => ['$', 'p', null, { children }]))}}]\n`;
  const cut = [rows.slice(0, 700), rows.slice(700, 1500), rows.slice(1500)];
  assert.equal(found(cut.map(c => `<script>self.__next_f.push(${JSON.stringify([1, c])})</script>`).join('')), wordCount(mine));
});

test('a long script of code is read quickly', () => {
  const started = performance.now();
  found(`<script>${'x=[1,{a:[('.repeat(60_000)}</script>`);
  assert.ok(performance.now() - started < 2000, `${performance.now() - started} ms`);
});
