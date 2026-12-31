// Article text: finding it in HTML and JSON, and measuring how much of it is
// present somewhere. Overlap is measured in runs of four words, so it doesn't
// matter how each source splits its paragraphs.
import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';

export const tokens = (s: string): string[] => s.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+/gu) ?? [];
export const wordCount = (paras: string[]) => paras.reduce((n, p) => n + tokens(p).length, 0);
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
const RUN = 4;

// The same paragraphs are compared again after every visit.
const known = new Map<string, string[]>();
export function runs(text: string): string[] {
  const before = known.get(text);
  if (before) return before;
  const t = tokens(text), out: string[] = [];
  for (let i = 0; i + RUN <= t.length; i++) out.push(t.slice(i, i + RUN).join(' '));
  if (known.size > 20_000) known.clear();
  known.set(text, out);
  return out;
}
export const runSet = (texts: string[]): Set<string> => new Set(texts.flatMap(runs));

export function share(reference: string[], present: Set<string>): number {
  const all = reference.flatMap(runs);
  return all.length ? all.filter(r => present.has(r)).length / all.length : 0;
}

export type PageFacts = {
  title: string; description: string; types: string[]; articleLike: boolean;
  /** isAccessibleForFree, when the Publication declares it. */
  free: boolean | null;
  declaredWords: number | null; body: string[]; section: string; article: string[];
  embedded: unknown[];
};

const asBool = (v: unknown): boolean | null => v === undefined || v === null ? null : /^true$/i.test(String(v)) ? true : /^false$/i.test(String(v)) ? false : null;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’' };
const codePoint = (n: number) => n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ';
const decodeEntities = (s: string) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => hex ? codePoint(parseInt(hex, 16)) : dec ? codePoint(+dec) : ENTITIES[name] ?? all);
/** Field names for a headline in page data, in the languages Publications write their code in. */
const HEADLINE = /^(title|headlines?|name|t[íi]tulo|nome|manchete|chamada|titular|nombre|titre|titolo|titel|tytu[łl])$/i;

/** Some Publications leave ad calls inside the article's metadata. Prose has colons, quotes and semicolons too, so only what prose never has counts. */
const CODE = /[\w$]\(\s{0,9}[{['"]|[{,]\s{0,9}"?[\w-]{1,60}"?\s{0,9}:\s{0,9}[^{}]{0,500}\}|"\s{0,9}:\s{0,9}[[{]|&&|\|\||\w\.\w{1,60}\s{0,9}=\s{0,9}["'\w]/;
// Every repeat is bounded, and names start at their first letter: page data holds long strings without a single space.
const CALL = /(?<![\w.$])[\w.$]{1,80}\(\s{0,9}[{['"][^()]{0,2000}\)\s{0,9};?|\{[^{}]{0,2000}\}/g;
/** Takes the code out and keeps the sentences around it. */
const withoutCode = (s: string) => !CODE.test(s) ? s : squash(s.replace(CALL, ' ')).split(/(?<=[.!?…]["”’»)]?)\s+/).filter(x => !CODE.test(x)).join(' ');
const splitBody = (s: string) => {
  const parts = s.replace(/<(script|style)\b[\s\S]*?(<\/\1>|$)/gi, '\n').replace(/<\/?(p|div|h\d|li|blockquote)\b[^>]*>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').split(/\n+/).map(p => squash(decodeEntities(p)));
  return parts.map(withoutCode).filter(p => p);
};

export function parseJsonish(text: string): unknown {
  try { return JSON.parse(text); } catch { /* maybe an assignment */ }
  const m = text.match(/^[^={]*?=\s*("[\s\S]*"|\{[\s\S]*\}|\[[\s\S]*\])\s*;?[\s\S]{0,40}$/);
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]);
    if (typeof v !== 'string') return v;
    try { return JSON.parse(v); } catch { return JSON.parse(decodeURI(v)); }
  } catch { return null; }
}

export function readPage(html: string): PageFacts {
  const none: PageFacts = { title: '', description: '', types: [], articleLike: false, free: null, declaredWords: null, body: [], section: '', article: [], embedded: [] };
  if (!/<\w/.test(html)) return none;
  const { document } = parseHTML(/<html/i.test(html) ? html : `<!doctype html><html><head></head><body>${html}</body></html>`);
  const meta = (k: string) => document.querySelector(`meta[property="${k}"], meta[name="${k}"]`)?.getAttribute('content') ?? '';
  const nodes: Record<string, any>[] = [];
  const embedded: unknown[] = [];
  const flatten = (n: any) => { if (Array.isArray(n)) n.forEach(flatten); else if (n && typeof n === 'object') { nodes.push(n); flatten(n['@graph'] ?? null); if (n.mainEntity) flatten(n.mainEntity); } };
  for (const s of document.querySelectorAll('script')) {
    const text = s.textContent ?? '';
    if (/ld\+json/i.test(s.getAttribute('type') ?? '')) { try { flatten(JSON.parse(text.replace(/[\u0000-\u001f]+/g, ' '))); } catch { /* broken JSON-LD is common */ } }
    else if (text.length > 1000 && !s.getAttribute('src')) { const v = parseJsonish(text.trim()); if (v) embedded.push(v); }
  }
  const typesOf = (n: any) => [n['@type'] ?? []].flat().map(String);
  const main = nodes.find(n => typesOf(n).some(t => /Article|Posting|Report|Review|Analysis/i.test(t)));
  const types = main ? typesOf(main) : [];
  const micro = document.querySelector('[itemprop="isAccessibleForFree"]');
  const tier = meta('article:content_tier').toLowerCase();
  const free = asBool(main?.isAccessibleForFree ?? nodes.find(n => 'isAccessibleForFree' in n)?.isAccessibleForFree)
    ?? asBool(micro?.getAttribute('content') || micro?.textContent?.trim())
    ?? (tier === 'locked' ? false : tier === 'free' ? true : null);

  for (const el of document.querySelectorAll('script,style,noscript,template,iframe,svg,button,form,nav,.twitter-tweet,.instagram-media,.tiktok-embed,.bluesky-embed')) el.remove();
  // Text a Paywall hides is still text that arrived; Readability would skip it.
  for (const el of document.querySelectorAll('[style],[hidden],[aria-hidden]')) for (const a of ['style', 'hidden', 'aria-hidden']) el.removeAttribute(a);
  const title = meta('og:title') || document.title || '';
  let article: string[] = [];
  try {
    const got = new Readability(document as any, { charThreshold: 200 }).parse();
    if (got?.content) {
      const inner = parseHTML(`<!doctype html><html><body>${got.content}</body></html>`).document;
      for (const el of inner.querySelectorAll('p,li,blockquote,h2,h3,h4,td,div,section')) {
        const own = el.matches('div,section') ? [...el.childNodes].filter(n => n.nodeType === 3 || (n.nodeType === 1 && /^(A|B|I|EM|STRONG|SPAN)$/.test((n as any).tagName))).map(n => n.textContent).join(' ')
          : el.querySelector('p,li,blockquote') ? '' : el.textContent ?? '';
        const text = squash(own);
        if (tokens(text).length < 8) continue;
        const linked = [...el.querySelectorAll('a')].reduce((n, a) => n + (a.textContent ?? '').length, 0);
        if (linked < text.length * 0.6 && !article.includes(text)) article.push(text);
      }
    }
  } catch { /* unparseable page: no article */ }
  return {
    title: squash(title), description: squash(meta('og:description') || meta('description')), types,
    articleLike: types.length > 0 || /article/i.test(meta('og:type')),
    free, declaredWords: Number(main?.wordCount) || null,
    body: typeof main?.articleBody === 'string' ? splitBody(main.articleBody) : [],
    section: [main?.articleSection ?? meta('article:section')].flat().join(' '), article, embedded,
  };
}

/** The article inside a JSON value, located by phrases known to belong to it. */
export function articleInData(root: unknown, anchors: Set<string>): string[] {
  if (!anchors.size) return [];
  // An address holds the headline's words too, and ad code quotes addresses.
  const has = (s: string) => runs(s.split(/\s+/).map(w => w.replace(/https?:.*/i, '')).filter(w => w.split(/\/|%2f/i).length < 3).join(' ')).some(r => anchors.has(r));
  const prose = (v: unknown, out: string[] = []): string[] => {
    if (typeof v === 'string') { if (v.length > 40 && /\s/.test(v)) out.push(...splitBody(v).filter(p => tokens(p).length >= 8)); }
    else if (v && typeof v === 'object') for (const x of Object.values(v)) prose(x, out);
    return out;
  };
  // A list of teasers, each with its own link and headline, is a feed, not an article.
  const isFeed = (v: unknown) => Array.isArray(v) && v.filter(x => x && typeof x === 'object' && Object.keys(x).some(k => /^(web_?)?url$|link|href|canonical|slug|path|publi[sc]/i.test(k)) && Object.keys(x).some(k => HEADLINE.test(k))).length >= 2;
  let best: string[] = [];
  const consider = (p: string[]) => { const u = [...new Set(p)]; if (wordCount(u) > wordCount(best) && wordCount(u) < 15000) best = u; };
  const visit = (v: unknown, lists: unknown[][]) => {
    if (typeof v === 'string') {
      if (v.length < 60 || !has(v)) return;
      consider(prose(v));
      const near = lists.at(-1);
      if (near && !isFeed(near)) consider(prose(near));
    } else if (Array.isArray(v)) v.forEach(x => visit(x, [...lists, v]));
    else if (v && typeof v === 'object') Object.values(v).forEach(x => visit(x, lists));
  };
  visit(root, []);
  return best;
}
