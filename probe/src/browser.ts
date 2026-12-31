// Opens articles in Firefox and records evidence. Makes no judgement about it.
import puppeteer, { type Browser, type BrowserContext, type Page } from 'puppeteer-core';
import { acceptConsent, capture, dismissOverlay, expandArticle, sample } from './page.ts';
import { PROMPT } from './prompts.ts';
import type { Capture, Condition, Genre, Sample, Visit } from './types.ts';
import { PAYWALL_REQUEST } from './vendors.ts';

const FIREFOX = process.env.FIREFOX_PATH ?? '/Applications/Firefox.app/Contents/MacOS/firefox';
const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

export type Timing = { settleMs: number; scrollSteps: number; scrollPauseMs: number };
/** Most Paywalls are drawn a few seconds after load; under 7 s reads the page as open. */
export const DEFAULT_TIMING: Timing = { settleMs: 8000, scrollSteps: 10, scrollPauseMs: 350 };

export type VisitRequest = { url: string; genre: Genre; condition: Condition; position?: number; screenshot?: string };

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
export const domainOf = (host: string) => /^[\d.]+$|^localhost$/.test(host) ? host
  : host.split('.').slice(/\.(com|net|org|gov|co|inf|jor)\.\w\w$/.test(host) ? -3 : -2).join('.');

/**
 * Resolves to null when `f` fails or takes too long: a busy page must not stall
 * the run. Takes a function because Puppeteer throws at once, not through the
 * promise, when an ad's iframe has gone.
 */
const attempt = async <T>(f: () => Promise<T>, ms = 20000): Promise<T | null> => {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([f(), new Promise<null>(r => { timer = setTimeout(() => r(null), ms); })]); }
  catch { return null; } finally { clearTimeout(timer); }
};

/** One reader: cookies and storage are shared by its visits and by nothing else. */
export class Reader {
  private readonly context: BrowserContext;
  private readonly prober: Prober;
  constructor(context: BrowserContext, prober: Prober) { this.context = context; this.prober = prober; }

  async visit(ask: VisitRequest): Promise<Visit> {
    const order = ++this.prober.order;
    const started = Date.now();
    const visit: Visit = {
      id: `${String(order).padStart(3, '0')}-${ask.condition}`, url: ask.url, genre: ask.genre, condition: ask.condition,
      position: ask.position ?? 1, order, at: new Date().toISOString(), ms: 0, error: null, status: null, finalUrl: ask.url,
      capture: null, scrollLocked: false, samples: [], actions: [], hosts: [], paywallRequests: [], blocked: [], storageKeys: [],
      documentHtml: '', renderedHtml: '', data: [], screenshot: null,
    };
    let page: Page | null = null;
    try {
      page = await this.context.newPage();
      await this.record(page, ask, visit, started);
    } catch (e) {
      visit.error = String(e).split('\n')[0].slice(0, 200);
    }
    const opened = page;
    if (opened) await attempt(() => opened.close(), 5000);
    visit.ms = Date.now() - started;
    return visit;
  }

  private async record(page: Page, ask: VisitRequest, visit: Visit, started: number) {
    const { settleMs, scrollSteps, scrollPauseMs } = this.prober.timing;
    const own = domainOf(new URL(ask.url).hostname);
    const hosts = new Set<string>(), paywall = new Set<string>();
    const pending: Promise<void>[] = [];
    await page.setViewport({ width: 1280, height: 800 });
    if (ask.condition === 'ua-googlebot') await page.setUserAgent({ userAgent: GOOGLEBOT });
    if (ask.condition === 'block-vendor' || ask.condition === 'block-third-party') {
      await page.setRequestInterception(true);
      page.on('request', r => {
        const u = r.url();
        const script = r.headers()['sec-fetch-dest'] === 'script' || /\.m?js(\?|$)/.test(u);
        const third = /^https?:/.test(u) && domainOf(new URL(u).hostname) !== own;
        const drop = !r.isNavigationRequest() && (ask.condition === 'block-vendor' ? PAYWALL_REQUEST.test(u) : script && third);
        if (drop) { visit.blocked.push(u.slice(0, 200)); r.abort().catch(() => {}); } else r.continue().catch(() => {});
      });
    }
    page.on('dialog', d => { d.dismiss().catch(() => {}); });
    page.on('request', r => {
      const u = r.url();
      if (!/^https?:/.test(u)) return;
      const host = new URL(u).hostname;
      if (domainOf(host) !== own) hosts.add(host);
      if (PAYWALL_REQUEST.test(u)) paywall.add(u.slice(0, 200));
    });
    page.on('response', r => {
      const type = r.headers()['content-type'] ?? '';
      const main = r.request().isNavigationRequest() && r.frame() === page.mainFrame();
      if (main && r.url() === 'https://www.google.com/') return;
      if (main) visit.status = r.status();
      if (!main && !/json/.test(type)) return;
      pending.push((async () => {
        const buf = await r.buffer();
        const charset = (/charset=["']?([\w-]+)/i.exec(type) ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0, 4096).toString('latin1')))?.[1] ?? 'utf-8';
        let text: string;
        try { text = new TextDecoder(charset).decode(buf); } catch { text = buf.toString('utf8'); }
        if (main) visit.documentHtml = text;
        else if (text.length > 500 && text.length < 5_000_000) visit.data.push({ url: r.url().slice(0, 300), text });
      })().catch(() => {}));
    });

    page.setDefaultNavigationTimeout(35000);
    try {
      if (ask.condition === 'referer-google') await this.arriveFromGoogle(page, ask.url);
      else await page.goto(ask.url, { waitUntil: 'domcontentloaded' });
    } catch (e) { if (!/timeout/i.test(String(e))) throw e; visit.actions.push('navigation timed out'); }

    const p = page;
    const loaded = Date.now();
    const take = async (phase: Sample['phase']) => {
      const s = await attempt(() => p.evaluate(sample), 5000);
      if (s) visit.samples.push({ t: Date.now() - loaded, phase, ...s });
    };
    let consents = 0, nextConsent = Math.min(1500, settleMs / 3);
    while (Date.now() - loaded < settleMs) {
      await take('load');
      if (consents < 2 && Date.now() - loaded > nextConsent) {
        for (const f of p.frames()) {
          const label = await attempt(() => f.evaluate(acceptConsent), 3000);
          if (label) { visit.actions.push(`consent: ${label}`); consents++; break; }
        }
        nextConsent += 2000;
      }
      await sleep(300);
    }

    // Scroll with a real wheel: a locked page stays put, whatever its CSS says.
    const where = () => p.evaluate(() => ({ y: scrollY, tall: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0) - innerHeight, marks: [...document.querySelectorAll('p')].slice(0, 40).map(e => Math.round(e.getBoundingClientRect().top)) }));
    await p.mouse.move(640, 420);
    const before = await attempt(() => where(), 5000);
    for (let i = 0; i < scrollSteps; i++) {
      await attempt(() => p.mouse.wheel({ deltaY: 600 }), 5000);
      await sleep(scrollPauseMs);
      await take('scroll');
    }
    const after = await attempt(() => where(), 5000);
    if (before && after) {
      const moved = Math.abs(after.y - before.y) > 5 || after.marks.some((m, i) => before.marks[i] !== undefined && before.marks[i] - m > 50);
      visit.scrollLocked = before.tall > 100 && !moved;
    }

    const shoot = async () => { if (ask.screenshot && await attempt(() => p.screenshot({ path: ask.screenshot as `${string}.png` }), 15000)) visit.screenshot = ask.screenshot; };
    const look = async (): Promise<Capture | null> => {
      const c = await attempt(() => p.evaluate(capture, { prompt: PROMPT, locked: visit.scrollLocked }), 40000);
      if (c) c.prompts.push(...await this.framePrompts(p));
      return c;
    };
    visit.capture = await look();
    visit.renderedHtml = await attempt(() => p.content()) ?? '';
    await shoot();

    // What an ordinary reader can wave away isn't a Paywall, so try, then look again.
    const url = p.url();
    // Boxes stack: a subscription ad can sit on top of the Paywall itself.
    const boxed = () => !!visit.capture && (visit.capture.overlays.length > 0 || visit.capture.prompts.some(o => o.overlay));
    for (let i = 0; i < 4; i++) {
      const press = (i === 0 ? await attempt(() => p.evaluate(expandArticle, PROMPT), 5000) : null)
        ?? (boxed() ? await attempt(() => p.evaluate(dismissOverlay), 5000) : null);
      if (!press) break;
      await sleep(1500);
      if (p.url() !== url) { visit.actions.push(`${press} (left the page)`); break; }
      const y = (await attempt(() => where(), 5000))?.y ?? 0;
      await attempt(() => p.mouse.wheel({ deltaY: y > 600 ? -600 : 600 }), 5000);
      await sleep(400);
      const now = await attempt(() => where(), 5000);
      const locked = visit.scrollLocked;
      if (now && now.y !== y) visit.scrollLocked = false;
      const again = await look();
      if (!again) { visit.scrollLocked = locked; break; }
      visit.capture = again;
      visit.actions.push(press);
      await shoot();
    }

    visit.finalUrl = url;
    visit.storageKeys = await attempt(() => p.evaluate(() => {
      const keys = document.cookie.split(';').map(c => 'cookie:' + c.split('=')[0].trim()).filter(k => k !== 'cookie:');
      try { keys.push(...Object.keys(localStorage).map(k => 'local:' + k)); } catch { /* storage blocked */ }
      return keys.slice(0, 200);
    }), 5000) ?? [];
    await attempt(() => Promise.all(pending), 5000);
    visit.hosts = [...hosts].sort();
    visit.paywallRequests = [...paywall];
    if (!visit.capture) visit.error = `page did not answer after ${Math.round((Date.now() - started) / 1000)} s`;
  }

  /**
   * Follows a link from a stand-in for google.com, so both the header and
   * `document.referrer` say Google. Firefox ignores Puppeteer's own `referer`.
   */
  private async arriveFromGoogle(page: Page, url: string) {
    const google = 'https://www.google.com/';
    await page.setRequestInterception(true);
    page.on('request', r => {
      if (r.url() === google && r.isNavigationRequest()) r.respond({ status: 200, contentType: 'text/html', body: `<meta name="referrer" content="unsafe-url"><a href="${url.replace(/"/g, '%22')}">result</a>` }).catch(() => {});
      else r.continue().catch(() => {});
    });
    await page.goto(google);
    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.evaluate(() => document.querySelector('a')!.click())]);
  }

  /** Vendors such as Piano draw their offer in an iframe, which the page itself can't read. */
  private async framePrompts(page: Page): Promise<Capture['prompts']> {
    const out: Capture['prompts'] = [];
    const kw = new RegExp(PROMPT, 'i');
    for (const f of page.frames()) {
      if (f === page.mainFrame()) continue;
      const text = await attempt(() => f.evaluate(() => (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 600)), 2000);
      if (!text || !kw.test(text)) continue;
      const handle = await attempt(() => f.frameElement(), 2000);
      const box = handle && await attempt(() => handle.evaluate(el => {
        const r = el.getBoundingClientRect();
        let fixed = false;
        for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) if (getComputedStyle(e).position === 'fixed') fixed = true;
        const shown = getComputedStyle(el).visibility === 'visible' && r.width > 40 && r.height > 40;
        return { y: Math.round(r.top + scrollY), area: shown ? Math.round(r.width * r.height) : 0, overlay: fixed && r.width * r.height >= 0.25 * innerWidth * innerHeight, name: 'iframe' + (el.id ? '#' + el.id : '') };
      }), 2000);
      if (box && box.area >= 20000) out.push({ text, selector: box.name, y: box.y, area: box.area, overlay: box.overlay });
    }
    return out;
  }

  close() { return attempt(() => this.context.close(), 8000); }
}

export class Prober {
  order = 0;
  readonly timing: Timing;
  private readonly browser: Browser;
  private constructor(browser: Browser, timing: Timing) { this.browser = browser; this.timing = timing; }

  static async launch(opts: { headless?: boolean; timing?: Timing } = {}) {
    const start = () => puppeteer.launch({
      browser: 'firefox', executablePath: FIREFOX, headless: opts.headless ?? true,
      // The default of 3 minutes would let one stuck command stall the run.
      protocolTimeout: 40_000,
      extraPrefsFirefox: {
        // Keep pages in the background running at full speed: Paywalls are drawn by timers.
        'dom.timeout.enable_budget_throttling': false, 'dom.min_background_timeout_value': 4,
        'dom.timeout.throttling_delay': 0, 'dom.suspend_inactive.enabled': false,
        'browser.tabs.unloadOnLowMemory': false, 'media.autoplay.default': 5, 'media.autoplay.blocking_policy': 2,
        // Headless Firefox still plays sound, and Publications have live radio.
        'media.volume_scale': '0.0',
        'general.smoothScroll': false,
      },
    });
    // On a busy machine Firefox sometimes takes too long to start.
    const browser = await start().catch(start);
    return new Prober(browser, opts.timing ?? DEFAULT_TIMING);
  }

  async reader() { return new Reader(await this.browser.createBrowserContext(), this); }

  /** A visit by someone who has never been to the Publication. */
  async once(ask: VisitRequest): Promise<Visit> {
    const reader = await this.reader();
    try { return await reader.visit(ask); } finally { await reader.close(); }
  }
  close() { return attempt(() => this.browser.close(), 10000); }
}
