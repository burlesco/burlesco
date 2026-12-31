// Verdicts from made-up visits, for evidence that is hard to stage in a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse } from '../src/analyse.ts';
import type { Prober } from '../src/browser.ts';
import { investigate } from '../src/experiment.ts';
import { PROMPT, TO_READ_ON } from '../src/prompts.ts';
import { RELEASES, type BlockState, type Condition, type Genre, type Prompt, type Visit } from '../src/types.ts';
import { prose } from './publication.ts';

type Made = {
  /** Paragraphs in the document the server sent. */
  sent: string[];
  /** Paragraphs in front of the reader; everything sent, unless told otherwise. */
  shown?: string[]; hiddenAs?: BlockState;
  prompt?: boolean; say?: string; overlaid?: boolean; ld?: Record<string, unknown>; condition?: Condition; position?: number; finalUrl?: string; status?: number;
};
const OFFER: Omit<Prompt, 'y'> = { text: 'Assine agora por R$ 1,90 e leia todo o conteúdo exclusivo para assinantes', selector: 'section', overlay: false, area: 300_000 };
let order = 0;
function visit(n: number, { sent, shown = sent, hiddenAs, prompt = false, say = OFFER.text, overlaid = false, ld, condition = 'fresh', position = 1, finalUrl, status = 200 }: Made): Visit {
  const url = `https://jornal.com.br/politica/${n}`;
  const html = `<html><head><title>Título ${n}</title><meta property="og:type" content="article"><script type="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', headline: `Título ${n}`, ...ld })}</script></head><body><article>${sent.map(p => `<p>${p}</p>`).join('')}</article></body></html>`;
  const blocks = sent.flatMap((text, i) => shown.includes(text) ? [{ text, state: 'visible' as const, y: 200 + i * 100 }] : hiddenAs ? [{ text, state: hiddenAs, y: 200 + i * 100 }] : []);
  return {
    id: `${String(++order).padStart(3, '0')}-${condition}`, url, genre: 'news', condition, position, order, at: '', ms: 1, error: null, status, finalUrl: finalUrl ?? url,
    capture: { url, title: `Título ${n}`, links: 40, bodyChars: 9000, viewport: 900, blocks, prompts: prompt ? [{ ...OFFER, text: say, overlay: overlaid, y: 300 + shown.length * 100 }] : [], overlays: overlaid ? [{ text: say, selector: 'div', share: 1 }] : [] },
    scrollLocked: false, samples: [{ t: 0, phase: 'load', words: 100, overlay: false, lock: false }], actions: [], hosts: [], paywallRequests: [], blocked: [], storageKeys: [], documentHtml: html, renderedHtml: html, data: [], screenshot: null,
  };
}
/** Four articles, each visited twice as a new reader and once with every Release. */
const judge = (make: (n: number, condition: Condition, again: boolean) => Made) => analyse('jornal', [1, 2, 3, 4].flatMap(n =>
  (['fresh', 'fresh', ...RELEASES] as const).map((condition, i) => visit(n, { condition, ...make(n, condition, i === 1) }))));
const text = (n: number, paragraphs: number) => prose(`artigo ${n}`, paragraphs);

test('a long teaser with a prompt after it is not an open article', () => {
  for (const paragraphs of [5, 6, 8]) {
    const f = judge(n => ({ sent: text(n, paragraphs), prompt: true }));
    assert.equal(f.paywall, 'unknown', JSON.stringify(f.genres));
    assert.ok(f.articles.every(a => a.verdict === 'inconclusive'));
  }
});

test('the same prompt under a teaser, once a declared length shows text is missing, is a Hard paywall', () => {
  const f = judge(n => ({ sent: text(n, 5), prompt: true, ld: { wordCount: 900 } }));
  assert.equal(f.genres[0].kind, 'hard', JSON.stringify(f.genres));
});

test('a whole article declared as paid, with a prompt below it, is not a Hard paywall', () => {
  for (const ld of [{ isAccessibleForFree: false }, { isAccessibleForFree: false, wordCount: 900 }]) {
    const f = judge(n => ({ sent: text(n, 20), prompt: true, ld }));
    assert.equal(f.paywall, 'no', JSON.stringify(f.genres));
    assert.notEqual(f.genres[0].confidence, 'high');
  }
});

test('complete briefs with a prompt below them are inconclusive, unless their length is declared', () => {
  const brief = (ld?: Record<string, unknown>) => judge(n => ({ sent: text(n, 3), prompt: true, ld }));
  assert.equal(brief().paywall, 'unknown');
  assert.equal(brief({ wordCount: 135 }).paywall, 'no');
});

test('a teaser whose prompt failed to appear once is not an open article', () => {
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
  assert.match(f.genres[0].notes.join(), /judged only by how short/);
});

test('a prompt covering 200 to 500 words of unknown length may cover only a teaser', () => {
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

const open = (n: number, more: Partial<Made> = {}) => visit(n, { sent: text(n, 14), ...more });
const stopped = (n: number, more: Partial<Made> = {}) => open(n, { shown: text(n, 2), hiddenAs: 'covered', prompt: true, ...more });
const nth = (position: number) => ({ condition: 'sequence' as const, position });

test('an Allowance enforced by sending the reader away is an Allowance', () => {
  for (const away of [{ finalUrl: 'https://conta.jornal.com.br/entrar' }, { status: 401 }, { status: 402 }]) {
    const f = analyse('jornal', [...[1, 2, 3].map(n => open(n)), ...[1, 2, 3].map(n => open(n, nth(n))), ...[4, 5].flatMap(n => [open(n, { ...nth(n), ...away }), open(n)])]);
    const news = f.genres[0], all = JSON.stringify(news);
    assert.equal(news.kind, 'soft', all);
    assert.deepEqual(news.triggers.map(t => t.kind), ['allowance'], all);
    assert.equal(news.allowance.free, 3, all);
  }
});

test('when the later pages of a sequence fail, "no Paywall" is not certain', () => {
  const f = analyse('jornal', [...[1, 2, 3].map(n => open(n)), ...[1, 2, 3].map(n => open(n, nth(n))), ...[4, 5].map(n => open(n, { ...nth(n), status: 429 }))]);
  assert.notEqual(f.genres[0].confidence, 'high');
  assert.match(f.genres[0].notes.join(), /can't be ruled out/);
});

test('a Paywall that comes and goes is not a count kept by the server', () => {
  const f = analyse('jornal', [open(1), open(2), open(3), open(4), open(1, nth(1)), stopped(2, nth(2)), stopped(2), open(1), open(3, nth(3)), open(4, nth(4))]);
  const news = f.genres[0], all = JSON.stringify(news);
  assert.equal(f.articles[1].blockedWhen, 'varies', all);
  assert.equal(news.allowance.countedBy, null, all);
  assert.notEqual(news.confidence, 'high', all);
  assert.doesNotMatch(news.notes.join(), /server/, all);
});

test('the size of an Allowance counts the articles read, not the ones opened', () => {
  for (const fifth of [stopped(5, nth(5)), open(5, { ...nth(5), status: 503 })]) {
    const f = analyse('jornal', [...[1, 2, 3, 4].map(n => open(n)), ...[1, 2, 3, 4].map(n => open(n, nth(n))), fifth, ...(fifth.status === 503 ? [] : [stopped(5), stopped(5)]), open(6, nth(6)), stopped(7, nth(7)), open(7), open(6)]);
    assert.equal(f.genres[0].allowance.free, 5, JSON.stringify(f.genres[0]));
  }
});

test('a prompt seen beside whole articles does not prove a short text whole', () => {
  const f = judge(n => ({ sent: text(n, n < 3 ? 14 : 3), prompt: true }));
  assert.deepEqual(f.articles.map(a => a.verdict), ['open', 'open', 'inconclusive', 'inconclusive']);
});

test('an article new readers see to the end, and later ones do not, is Soft', () => {
  const brief = (n: number, more: Partial<Made> = {}) => visit(n, { sent: text(n, 3), prompt: true, ...more });
  const cut = (n: number, more: Partial<Made> = {}) => brief(n, { shown: text(n, 1), ...more });
  const f = analyse('jornal', [brief(1), open(2), open(2, nth(1)), cut(1, nth(2)), brief(1)]);
  assert.equal(f.articles[0].verdict, 'soft', JSON.stringify(f.articles[0]));
});

test('an Allowance is a range when an article before its end may have been a teaser', () => {
  const f = analyse('jornal', [open(1), open(2), open(1, nth(1)), open(2, nth(2)), visit(3, { sent: text(3, 3), prompt: true, ...nth(3) }), stopped(4, nth(4)), open(4)]);
  const { free, atLeast, atMost } = f.genres[0].allowance;
  assert.deepEqual({ free, atLeast, atMost }, { free: null, atLeast: 2, atMost: 3 });
});

test('an ad beside a text shorter than its declared length does not make it blocked', () => {
  const f = judge(n => ({ sent: text(n, n < 4 ? 14 : 5), prompt: true, ld: n < 4 ? undefined : { wordCount: 900 } }));
  assert.equal(f.articles[3].verdict, 'inconclusive');
  assert.equal(f.articles[3].blockedWhen, null);
});

test('a teaser of 200 to 500 words that fades out may be only a teaser', () => {
  for (const hiddenAs of ['faded', 'clipped'] as const) {
    const f = judge(n => ({ sent: text(n, 5), shown: text(n, 4), hiddenAs, prompt: true }));
    assert.ok(f.articles.every(a => a.verdict === 'inconclusive'), JSON.stringify(f.articles[0]));
  }
});

test('opinion visited after news used up a count kept by the server is in doubt', () => {
  const news = [open(1), open(2), open(3), open(1, nth(1)), open(2, nth(2)), stopped(3, nth(3)), stopped(3), stopped(1)];
  const opinion = [4, 5, 6, 7].flatMap(n => [stopped(n), stopped(n)]).map(v => ({ ...v, genre: 'opinion' as const }));
  const found = analyse('jornal', [...news, ...opinion]).genres[1];
  assert.equal(found.kind, 'soft', JSON.stringify(found));
  assert.notEqual(found.confidence, 'high');
  assert.equal(found.triggers[0].kind, 'inconclusive');
});

test('text sent only as metadata was never put on the page', () => {
  const f = judge(n => ({ sent: text(n, 1), prompt: true, ld: { articleBody: text(n, 14).join('\n') } }));
  assert.deepEqual(f.genres[0].concealments, ['unrendered'], JSON.stringify(f.genres[0]));
  assert.equal(f.genres[0].releases.find(r => r.name === 'read-html')?.worked, 4);
});

test('"no Paywall" needs most of the articles to be settled', () => {
  const f = judge(n => n % 2 ? { sent: text(n, 14) } : { sent: text(n, 2), prompt: true });
  assert.equal(f.paywall, 'unknown', JSON.stringify(f.genres));
});

// The plan of src/experiment.ts, run against a Publication that lives in memory.
type Session = Set<number>;
async function plan(publication: (n: number, genre: Genre, ip: Session, session: Session) => Made) {
  const ip: Session = new Set();
  let n = 0;
  const open = async (ask: Ask, session: Session) => {
    const id = Number(ask.url.split('/').pop());
    return { ...visit(id, { ...publication(id, ask.genre, ip, session), condition: ask.condition, position: ask.position }), url: ask.url, genre: ask.genre };
  };
  const prober = { get order() { return n++; }, once: (ask: Ask) => open(ask, new Set()), reader: async () => { const session: Session = new Set(); return { visit: (ask: Ask) => open(ask, session), close: async () => {} }; } };
  const pool = (genre: Genre, from: number) => Array.from({ length: 14 }, (_, i) => ({ url: `https://jornal.com.br/${genre}/${from + i}`, genre }));
  return analyse('jornal', await investigate(prober as unknown as Prober, [...pool('news', 1), ...pool('opinion', 101)], { articles: 4, sequence: 8, pauseMs: 0 }));
}
type Ask = { url: string; genre: Genre; condition: Condition; position?: number };
const covered = (n: number): Made => ({ sent: text(n, 14), shown: text(n, 2), hiddenAs: 'covered', prompt: true });
/** Counts each new article once; those already counted stay open. */
const counts = (size: number, seen: Session, n: number) => seen.has(n) || seen.size < size ? !!seen.add(n) : false;

test('articles blocked once a server has counted enough different ones are not reported as paid', async () => {
  for (const size of [2, 5, 8, 12]) {
    const f = await plan((n, _g, ip) => counts(size, ip, n) ? { sent: text(n, 14) } : covered(n));
    for (const g of f.genres) {
      assert.notEqual(g.confidence, 'high', `${size}: ${JSON.stringify(g)}`);
      assert.ok(!g.triggers.some(t => t.kind !== 'inconclusive'), `${size}: ${JSON.stringify(g.triggers)}`);
    }
  }
});

test('articles that open after a block show that the blocked ones are paid', async () => {
  const f = await plan((n, genre) => genre === 'opinion' || n % 4 === 0 ? covered(n) : { sent: text(n, 14) });
  assert.deepEqual(f.genres.map(g => [g.triggers.map(t => t.kind).join(), g.confidence]), [['selected-articles', 'high'], ['every-article', 'high']], JSON.stringify(f.genres));
});

test('an Allowance counted by the browser is measured, whatever it counts', async () => {
  const f = await plan((n, _g, _ip, session) => counts(3, session, n) ? { sent: text(n, 14) } : covered(n));
  assert.deepEqual(f.genres.map(g => [g.allowance.free, g.allowance.countedBy, g.confidence]), [[3, 'browser', 'high'], [3, 'browser', 'high']], JSON.stringify(f.genres));
});

test('"every article" is only said after looking further than the first few', async () => {
  const f = await plan(n => n % 100 > 4 ? { sent: text(n, 14) } : covered(n));
  assert.deepEqual(f.genres.map(g => g.triggers.map(t => t.kind).join()), ['selected-articles', 'selected-articles'], JSON.stringify(f.genres));
});

test('a prompt that says the Allowance is used up is understood, however it says so', () => {
  for (const say of ["You've read your last free article. Subscribe to continue.", 'You have no free articles left this month. Subscribe now', 'Você já leu todas as suas matérias gratuitas deste mês. Assine', 'Você já leu 5 de 5 matérias gratuitas. Assine para continuar lendo', 'Has leído todos tus artículos gratuitos. Suscríbete']) {
    const [g] = judge(n => ({ ...covered(n), say })).genres;
    assert.deepEqual([g.triggers.map(t => t.kind), g.confidence], [['allowance'], 'medium'], say);
  }
  for (const say of ['You have 2 free articles left. Subscribe now', 'Você já leu 1 de 5 matérias gratuitas. Assine']) assert.equal(judge(n => ({ ...covered(n), say })).genres[0].triggers[0].kind, 'every-article', say);
});

test('what a prompt asks for', () => {
  for (const [say, asks] of [
    ['Create a free account to continue reading', 'registration'], ['Cadastre-se grátis para continuar lendo', 'registration'], ['Sign in to continue reading this story', 'registration'],
    ['Assine agora e ganhe 1 mês grátis. Já é assinante? Faça login', 'subscription'], ['Subscribe now, first month free. Already a subscriber? Sign in to your account', 'subscription'], ['Abonnez-vous pour lire la suite', 'subscription'],
    ['Assine ou cadastre-se grátis para ler esta matéria', 'either'],
  ]) assert.deepEqual(judge(n => ({ ...covered(n), say })).genres[0].asks, [asks], say);
});

test('a consent dialog that offers a subscription instead is not a Paywall', () => {
  const say = 'Con tu consentimiento, nosotros y nuestros socios usamos cookies para tratar datos personales. Consentir y continuar. Rechazar y suscribirse';
  const f = judge(n => ({ sent: text(n, 14), shown: [], hiddenAs: 'covered', prompt: true, overlaid: true, say }));
  assert.equal(f.paywall, 'unknown', JSON.stringify(f.genres));
  assert.ok(f.articles.every(a => a.visits.every(v => v.problem === 'consent-wall')));
});

test('something drawn over the text that asks for nothing is not a Paywall', () => {
  assert.equal(judge(n => ({ sent: text(n, 14), shown: [], hiddenAs: 'covered' })).paywall, 'unknown');
});

test('judging after every visit gives the same answer as judging once', () => {
  // The first visit shows only a sidebar, so its page data leads to the sidebar's text.
  const state = `<script>window.__STATE__ = ${JSON.stringify({ aside: { components: text(9, 3).map(html => ({ type: 'text', html })) }, article: { components: text(1, 14).map(html => ({ type: 'text', html })) } })}</script>`;
  const make = () => {
    const one = visit(1, { sent: text(9, 1), prompt: true }), two = visit(1, { sent: text(1, 1), prompt: true });
    one.documentHtml = one.renderedHtml = one.documentHtml.replace('</body>', `${state}</body>`);
    return [one, two];
  };
  const bit = make();
  analyse('jornal', bit.slice(0, 1));
  const strip = (f: ReturnType<typeof analyse>) => f.articles.map(a => [a.verdict, a.referenceWords, a.concealment]);
  assert.deepEqual(strip(analyse('jornal', bit)), strip(analyse('jornal', make())));
  assert.ok(analyse('jornal', bit).articles[0].referenceWords > 300);
});

test('a few articles that may be paid keep "no Paywall" from being certain', async () => {
  const some = (made: (n: number) => Made) => plan(n => n % 5 === 0 ? made(n) : { sent: text(n, 14) });
  const unmarked = await some(n => ({ sent: text(n, 1), prompt: true }));
  assert.ok(unmarked.genres.every(g => g.confidence !== 'high'), JSON.stringify(unmarked.genres));
  for (const made of [{ ld: { isAccessibleForFree: false } }, { status: 402 }]) {
    const f = await some(n => ({ sent: text(n, 4), prompt: true, ...made }));
    assert.equal(f.paywall, 'unknown', JSON.stringify(f.genres));
  }
});

test('an article declared as free is not Hard because its declared length is wrong', () => {
  const f = judge(n => ({ sent: text(n, 8), prompt: true, ld: { isAccessibleForFree: true, wordCount: 900 } }));
  assert.equal(f.paywall, 'unknown', JSON.stringify(f.genres));
  // With no word on whether it is free, the length alone leaves a doubt.
  assert.equal(judge(n => ({ sent: text(n, 5), prompt: true, ld: { wordCount: 900 } })).genres[0].confidence, 'medium');
});

test('an Allowance counts every article one reader opened, whatever Genre each turns out to be', async () => {
  for (const every of [2, 3]) {
    const f = await plan((n, genre, _ip, session) => ({ ...counts(3, session, n) ? { sent: text(n, 14) } : covered(n), ld: genre === 'news' && n % every === 0 ? { articleSection: 'Opinião' } : {} }));
    for (const g of f.genres) assert.ok(g.allowance.free === 3 || g.confidence !== 'high', `${every}: ${JSON.stringify(g)}`);
    assert.equal(f.genres[0].allowance.free, 3, JSON.stringify(f.genres[0]));
  }
});

test('"every article" is in doubt when some were readable but may be teasers', async () => {
  const f = await plan(n => n % 4 === 0 ? { sent: text(n, 3), prompt: true } : covered(n));
  for (const g of f.genres) assert.deepEqual([g.triggers[0].kind, g.confidence], ['inconclusive', 'medium'], JSON.stringify(g));
});

test('a count that ran out on one Genre casts doubt on "every article" for the other', async () => {
  // Counted by the IP, on a Publication whose articles all may be teasers.
  const f = await plan((n, _genre, ip) => counts(3, ip, n) ? { sent: text(n, 3), prompt: true } : covered(n));
  for (const g of f.genres) assert.ok(!(g.confidence === 'high' && g.triggers.some(t => t.kind === 'every-article')), JSON.stringify(g));
});

test('"no" is not certain when some articles may be cut short', () => {
  const f = judge(n => n % 4 === 0 ? { sent: text(n, 6), ld: { isAccessibleForFree: true, wordCount: 900 } } : { sent: text(n, 14) });
  for (const g of f.genres) assert.notEqual(g.confidence, 'high', JSON.stringify(g));
});

test('a prompt right after a text a third shorter than declared leaves a doubt, unless declared as free', () => {
  const paywallOf = (ld: object) => judge(n => ({ sent: text(n, 6), prompt: true, ld: { wordCount: 380, ...ld } })).paywall;
  assert.equal(paywallOf({}), 'unknown');
  assert.equal(paywallOf({ isAccessibleForFree: true }), 'no');
});

test('four blocked articles are not enough to be sure that every article is paid', () => {
  const [g] = judge(covered).genres;
  assert.deepEqual([g.triggers[0].kind, g.confidence], ['every-article', 'medium'], JSON.stringify(g));
});

test('an ad over the page is not taken for the Paywall that stands in it', () => {
  const ad = { ...OFFER, text: 'Ano Novo: assine desde 29,90 por ano, com 50% de desconto', overlay: true, y: 900 };
  const visits = [1, 2, 3, 4].flatMap(n => (['fresh', 'fresh', ...RELEASES] as const).map(condition => {
    const v = visit(n, { ...covered(n), hiddenAs: 'clipped', say: 'Assine o jornal para continuar a ler', condition });
    v.capture!.prompts.unshift(ad);
    v.samples = [{ t: 0, phase: 'load', words: 90, overlay: false, lock: false }, { t: 9000, phase: 'scroll', words: 90, overlay: true, lock: false }];
    return v;
  }));
  const [g] = analyse('jornal', visits).genres;
  assert.match(g.promptText ?? '', /para continuar a ler/);
  assert.deepEqual(g.moments, ['load']);
});

test("a Paywall script of the Publication's own rules out a certain \"no\"", () => {
  const confidence = (request: string) => analyse('jornal', [1, 2, 3, 4].flatMap(n => (['fresh', 'fresh'] as const).map(condition => ({ ...visit(n, { sent: text(n, 14), condition }), paywallRequests: [request] })))).genres[0].confidence;
  assert.equal(confidence('https://jornal.com.br/paywall/wall.js'), 'medium');
  // Only the address counts, not one it quotes.
  assert.equal(confidence('https://ads.com/x?page=/como-funciona-o-paywall'), 'high');
});

test('a declared length that is only the teaser\'s does not hide the whole text', () => {
  const f = analyse('jornal', [1, 2, 3, 4].flatMap(n => (['fresh', 'fresh', ...RELEASES] as const).map(condition => ({
    ...visit(n, { sent: text(n, 3), prompt: true, ld: { wordCount: 135 }, condition }),
    data: [{ url: 'https://jornal.com.br/api', text: JSON.stringify({ article: { headline: `Título ${n}`, components: text(n, 14).map(html => ({ type: 'text', html })) } }) }],
  }))));
  assert.deepEqual([f.paywall, f.genres[0].kind], ['yes', 'soft'], JSON.stringify(f.genres));
});

test('text missing later on, with nothing to explain it, rules out a certain "no"', async () => {
  // The server counts views, and past four sends half the text without a word.
  let views = 0;
  const f = await plan(n => ({ sent: text(n, ++views > 4 ? 7 : 14) }));
  assert.notEqual(f.genres[0].confidence, 'high', JSON.stringify(f.genres[0]));
});

test('a brief that opens after the count ran out does not prove that the blocked articles are paid', async () => {
  const f = await plan((n, _genre, ip) => counts(12, ip, n) ? { sent: text(n, 14) } : n % 4 === 1 ? { sent: text(n, 3), prompt: true } : covered(n));
  for (const g of f.genres) assert.ok(!(g.confidence === 'high' && g.triggers.some(t => t.kind === 'selected-articles')), JSON.stringify(g));
});

test('a dialog over the whole text is the Paywall, whatever a box in the page says', () => {
  const visits = [1, 2, 3, 4].flatMap(n => (['fresh', 'fresh', ...RELEASES] as const).map(condition => {
    const v = visit(n, { ...covered(n), overlaid: true, say: 'Assine o jornal por R$ 1,90 no primeiro mês', condition });
    v.capture!.prompts.unshift({ ...OFFER, text: 'Leia também: conteúdo exclusivo para assinantes. Continue lendo', y: 1700 });
    v.samples = [{ t: 0, phase: 'load', words: 630, overlay: false, lock: false }, { t: 3500, phase: 'load', words: 630, overlay: true, lock: false }];
    return v;
  }));
  const [g] = analyse('jornal', visits).genres;
  assert.match(g.promptText ?? '', /primeiro mês/);
  assert.deepEqual(g.moments, ['delay']);
});

test('a teaser before a prompt in words nobody foresaw is not a certain "no"', () => {
  const [g] = judge(n => ({ sent: text(n, 2) })).genres;
  assert.notEqual(g.confidence, 'high', JSON.stringify(g));
});

test('registration is asked for in many ways, and a newsletter on top does not change that', () => {
  for (const say of ['Create an account to read this article', 'Informe seu e-mail para continuar lendo esta matéria', 'Cadastre-se grátis. Tenha acesso ao conteúdo completo desta matéria e receba nossa newsletter', 'Register for free to access this story and get our daily newsletter']) {
    assert.match(say, new RegExp(PROMPT, 'i'));
    const [g] = judge(n => ({ ...covered(n), say })).genres;
    assert.deepEqual([g.kind, g.asks], ['soft', ['registration']], `${say}: ${JSON.stringify(g)}`);
  }
});

test('what makes a prompt the price of reading on, in words seen on real Publications', () => {
  const asks = (say: string) => new RegExp(TO_READ_ON, 'i').test(say);
  for (const say of ['Assine para liberar este conteúdo', 'Assine agora para terminar de ler essa matéria', 'Crie uma conta para desbloquear a leitura', 'Continue lendo O Globo com acesso ilimitado', 'Assine o Observador para continuar a ler']) assert.ok(asks(say), say);
  for (const say of ['Ano Novo: assine desde 29,90€/ano', 'Copiar link Salvar para ler depois', 'Faça login em Observador com o Google Continuar', 'Assine a newsletter e receba as principais notícias']) assert.ok(!asks(say), say);
});

test('one article with its text faded, and no prompt, rules out a certain "no"', () => {
  const f = analyse('jornal', [1, 2, 3, 4, 5].flatMap(n => (['fresh', 'fresh', ...RELEASES] as const).map(condition =>
    visit(n, { ...n === 5 ? { sent: text(n, 5), shown: text(n, 1), hiddenAs: 'faded' as const } : { sent: text(n, 14) }, condition }))));
  assert.notEqual(f.genres[0].confidence, 'high', JSON.stringify(f.genres[0]));
});
