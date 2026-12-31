// Finds recent articles from a homepage URL alone: news sitemap, then RSS,
// then links on the homepage.
import { movedHost, plainHost } from './hosts.ts';
import type { Genre } from './types.ts';

export type Found = { url: string; published: string | null; genre: Genre };
export type Fetch = (url: string) => Promise<{ text: string; url: string } | null>;

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:162.0) Gecko/20100101 Firefox/162.0';
export const httpGet: Fetch = async url => {
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*' }, signal: AbortSignal.timeout(20000) });
    return r.ok ? { text: await r.text(), url: r.url } : null;
  } catch { return null; }
};

const OPINION = /^(opiniao|opini[oó]n|opinion|opinie|colunas?|colunistas?|blogs?|editoriais|editorial|cronicas?|(opiniao|colunas?|blogs?)-[\w-]+|ponto-de-vista)$/i;
const NOT_ARTICLE = /\/(web-?stories|videos?|podcasts?|programas|galerias?|fotos?|fotogaleria|ao-vivo|live|tags?|autor(es)?|author|newsletters?|infograficos?|especia(l|is)|assine|assinatura|login|busca|search)(\/|$)|\.(png|jpe?g|gif|svg|webp|ico|css|js|xml|json|pdf|mp4)$/i;

/** Judged by the sections in the address; the last part is the article's own title. */
export const genreOf = (url: string): Genre => new URL(url).pathname.split('/').filter(Boolean).slice(0, -1).some(s => OPINION.test(s)) ? 'opinion' : 'news';

/** Does the address look like one article, rather than a section, a video or a gallery? */
export function looksLikeArticle(url: string): boolean {
  const { pathname } = new URL(url);
  if (NOT_ARTICLE.test(pathname)) return false;
  const last = pathname.split('/').filter(Boolean).at(-1) ?? '';
  return last.split('-').length >= 4 || /\d{4}\/\d{2}|\d{6,}/.test(pathname);
}

const decode = (s: string) => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').trim();
const tag = (xml: string, name: string) => { const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)); return m ? decode(m[1]) : null; };

const within = (host: string, domain: string) => host === domain || host.endsWith('.' + domain);
const DAY = 86_400_000;

/** Takes turns between sections, so that one busy section or blog doesn't fill the sample. */
function spread(articles: Found[]): Found[] {
  const section = (f: Found) => new URL(f.url).pathname.split('/').slice(1, -1).filter(s => !/^\d+$|^(noticias?|post|artigo)$/.test(s)).join('/');
  const turns = [...Map.groupBy(articles, section).values()];
  return Array.from({ length: Math.max(0, ...turns.map(t => t.length)) }, (_, i) => turns.flatMap(t => t[i] ?? [])).flat();
}

export async function discover(home: string, want: number, get: Fetch = httpGet, now = Date.now()): Promise<{ articles: Found[]; trail: string[]; movedTo: string | null }> {
  const trail: string[] = [];
  const page = await get(home);
  // A Publication that moved has its articles at the new address.
  const movedTo = page && movedHost(home, page.url);
  if (page) home = page.url;
  if (movedTo) trail.push(`moved to ${movedTo}`);
  const base = new URL(home);
  const own = plainHost(home);
  const found = new Map<string, Found>();
  const add = (url: string | null, published: string | null) => {
    try {
      const u = new URL(url!, home);
      u.hash = '';
      for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid)/.test(k)) u.searchParams.delete(k);
      const same = plainHost(u.href) + u.pathname.replace(/\/$/, '') + u.search;
      if (!within(u.hostname, own) && !within(own, plainHost(u.href))) return;
      if (looksLikeArticle(u.href) && !found.has(same)) found.set(same, { url: u.href, published, genre: genreOf(u.href) });
    } catch { /* not a URL */ }
  };
  const have = (g: Genre) => [...found.values()].filter(f => f.genre === g).length;
  const enough = () => have('news') >= want && have('opinion') >= want;

  const robots = await get(base.origin + '/robots.txt');
  const declared = robots ? [...robots.text.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map(m => m[1]) : [];
  const isNews = (u: string) => /news|noticia/i.test(u);
  const queue = [...declared.filter(isNews), ...declared.filter(u => !isNews(u)), base.origin + '/sitemap-news.xml', base.origin + '/news-sitemap.xml'];
  const seen = new Set<string>();
  while (queue.length && seen.size < 12 && !enough()) {
    const url = queue.shift()!;
    if (seen.has(url)) continue;
    seen.add(url);
    const r = await get(url);
    if (!r) continue;
    const children = [...r.text.matchAll(/<sitemap>[\s\S]*?<\/sitemap>/g)].map(m => tag(m[0], 'loc')).filter(u => u !== null);
    if (children.length) { const news = children.filter(isNews); queue.unshift(...(news.length ? news.slice(0, 3) : children.slice(-2))); continue; }
    const entries = [...r.text.matchAll(/<url>[\s\S]*?<\/url>/g)].map(m => m[0]).filter(x => /<news:news>/.test(x));
    for (const x of entries) add(tag(x, 'loc'), tag(x, 'news:publication_date'));
    if (entries.length) trail.push(`sitemap ${new URL(url).pathname}: ${entries.length}`);
  }

  if (!enough()) {
    if (!page) trail.push('homepage unreachable');
    else {
      const feeds = [...page.text.matchAll(/<link[^>]+application\/(?:rss|atom)\+xml[^>]*>/gi)].map(m => m[0].match(/href=["']([^"']+)/)?.[1]).filter(h => h !== undefined);
      for (const f of feeds.slice(0, 3)) {
        const r = await get(new URL(f, home).href);
        const items = r ? [...r.text.matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/g)].map(m => m[0]) : [];
        for (const x of items) add(tag(x, 'link') || (x.match(/<link[^>]+href=["']([^"']+)/)?.[1] ?? null), tag(x, 'pubDate') ?? tag(x, 'published'));
        if (items.length) trail.push(`feed ${f}: ${items.length}`);
      }
      const links = [...page.text.matchAll(/href=["']([^"'#]+)["']/g)].map(m => decode(m[1]));
      const before = found.size;
      for (const l of links) add(l, null);
      trail.push(`homepage: ${found.size - before} more`);
      // Opinion is often missing from feeds, so open its section page if one is linked.
      if (have('opinion') < want) {
        const section = links.map(l => { try { return new URL(l, home); } catch { return null; } }).find(u => u && within(u.hostname, own) && /^\/(opiniao|opinion|opinie|colunistas|colunas|blogs)\/?$/i.test(u.pathname));
        const r = section ? await get(section.href) : null;
        if (r && section) { const n = found.size; for (const m of r.text.matchAll(/href=["']([^"'#]+)["']/g)) add(decode(m[1]), null); trail.push(`section ${section.pathname}: ${found.size - n} more`); }
      }
    }
  }
  // Some feeds stopped years ago, so homepage links (undated) go before old entries.
  const time = (f: Found) => (f.published && Date.parse(f.published)) || now - 14 * DAY;
  return { articles: spread([...found.values()].sort((a, b) => time(b) - time(a))), trail, movedTo };
}
