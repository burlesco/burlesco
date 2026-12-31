// Functions that run inside the page. Each must be self-contained: it is sent
// to the browser as source text.
import type { Capture, Sample } from './types.ts';

/** Words that ask for money, or for the subscription it buys. */
export const PAY = String.raw`assin(?:e|ar)\b(?! (?:[ao]s?|uma?|este|esse|esta|essa) (?:escritura|contrato|acordo|documento|termo|decreto|lei|carta|manifesto|cheque))|assinantes?\b|assinatura\b(?! (?:digital|eletr[ôo]nica))|subscri(?:be|ber|ption)|suscr[ií]b|suscriptor|suscripci|prenumer|subskryp|abonnez|abonn[ée]s?\b|s'abonner|abonnement|abonnier|abonnent|abbonat|abbonar|abbonament|members? only|for members\b|become a member|hazte soci|para soci[oa]s`;
/** Words that say the text is held back, without saying what for. */
export const HELD = String.raw`exclusiv[oa]s? para|dost[eę]p do|limite de (?:mat[ée]rias|leitura|artigos|not[íi]cias|acessos)|free articles?|(?:mat[ée]rias|artigos|not[íi]cias|art[íi]culos|articles) gratuit[oa]?s|continue reading|keep reading|lire la suite|weiterlesen|continuare a leggere|r[ée]serv[ée]e? aux`;
export const REGISTER = String.raw`cadastr|crie (?:a )?(?:sua )?conta|registe-se|registre-se|create (?:a |your )?(?:free )?account|register (?:to|for|now|free)|sign up to|reg[íi]strate|zarejestruj|cr[ée]ez (?:un|votre) compte|inscrivez-vous|registrieren|registrati\b`;
export const LOGIN = String.raw`fa[çc]a (?:o )?(?:seu )?login|entre (?:com|na) sua conta|sign in to|log in to|inicia sesi[óo]n|zaloguj|anmelden|einloggen|connectez-vous|accedi\b`;

/** Words that make the prompt the price of reading on, rather than an ad. */
export const BARRIER = String.raw`${HELD}|(?:para|to|and|e) (?:continu|terminar|ler|leer|read|unlock|finish|desbloque|liberar)|continu(?:e|ar) (?:lendo|a ler|a leitura|leyendo)|(?:leia|libere|desbloque(?:ie|ar)) (?:o |a |este |esta |todo |todos )|^desbloquear`;

/** Words that make a prompt, whatever it asks for. */
export const PROMPT = [PAY, HELD, REGISTER, LOGIN].join('|');

/** Everything a reader could see, block by block, with what hides each one. */
export function capture(arg: { prompt: string; locked: boolean }): Capture {
  const kw = new RegExp(arg.prompt, 'i');
  const vw = innerWidth, vh = innerHeight;
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  const count = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) || []).length;
  const name = (el: Element) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '')
    + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/)[0] : '');
  const alpha = (c: string) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return c === 'transparent' ? 0 : 1; const p = m[1].split(/[,/]/); return p.length > 3 ? parseFloat(p[3]) : 1; };
  const parentOf = (el: Element): Element | null => el.parentElement ?? ((el.getRootNode() as ShadowRoot).host ?? null);
  const paints = (s: CSSStyleDeclaration) => alpha(s.backgroundColor) > 0.1 || s.backgroundImage !== 'none' || (s.backdropFilter && s.backdropFilter !== 'none');

  // Text grouped by nearest block-level element, looking inside open shadow roots.
  const groups = new Map<Element, string>();
  const inline = new Map<Element, boolean>();
  const isInline = (el: Element) => { let v = inline.get(el); if (v === undefined) { v = /^(inline|contents)$/.test(getComputedStyle(el).display); inline.set(el, v); } return v; };
  const walk = (node: Node) => {
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) {
        const t = c.nodeValue || '';
        if (!t.trim()) continue;
        let el: Element | null = c.parentElement ?? (c.getRootNode() as ShadowRoot).host;
        while (el && el !== document.body && isInline(el)) el = parentOf(el);
        if (el) groups.set(el, (groups.get(el) || '') + ' ' + t);
      } else if (c.nodeType === 1) {
        const e = c as Element;
        if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|TEXTAREA|SELECT|IFRAME)$/i.test(e.tagName)) continue;
        if (e.shadowRoot) walk(e.shadowRoot);
        walk(e);
      }
    }
  };
  if (document.body) walk(document.body);

  const styleState = (el: Element) => {
    let opacity = 1;
    for (let e: Element | null = el; e && e !== document.documentElement; e = parentOf(e)) {
      const s = getComputedStyle(e);
      if (s.display === 'none' || (e === el && s.visibility !== 'visible')) return 'hidden';
      if (/blur\((?!0)/.test(s.filter)) return 'blurred';
      opacity *= parseFloat(s.opacity);
      if (opacity < 0.3) return 'faded';
      if (/gradient/.test(s.maskImage || '')) return 'faded';
      if (e === el && alpha(s.color) < 0.2) return 'faded';
    }
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return 'hidden';
    if (r.right < 0 || r.left > Math.max(vw, document.documentElement.scrollWidth)) return 'hidden';
    const own = getComputedStyle(el);
    if (/hidden|clip/.test(own.overflowY) && el !== document.body && el.scrollHeight > el.clientHeight * 1.4) return 'clipped';
    for (let e = parentOf(el); e && e !== document.body && e !== document.documentElement; e = parentOf(e)) {
      if (!/hidden|clip/.test(getComputedStyle(e).overflowY)) continue;
      const b = e.getBoundingClientRect();
      if (r.top + Math.min(r.height / 2, 24) > b.bottom) return 'clipped';
    }
    return null;
  };

  // The element that covers a point, if something large and painted sits on top of `el`.
  const bigArea = 0.25 * vw * vh;
  const coverAt = (el: Element, x: number, y: number) => {
    for (const top of document.elementsFromPoint(x, y)) {
      if (top === el || el.contains(top)) return null;
      if (top.contains(el)) {
        // A pseudo-element gradient on an ancestor is reported as the ancestor itself.
        for (const pseudo of ['::after', '::before']) {
          const s = getComputedStyle(top, pseudo);
          if (s.content !== 'none' && s.position === 'absolute' && s.pointerEvents !== 'none' && parseFloat(s.height) > 60 && /gradient/.test(s.backgroundImage)) return 'faded';
        }
        return null;
      }
      for (let e: Element | null = top; e && e !== document.body && !e.contains(el); e = parentOf(e)) {
        const r = e.getBoundingClientRect();
        const s = getComputedStyle(e);
        if (r.width * r.height >= bigArea && (paints(s) || /^(IFRAME|IMG|VIDEO|CANVAS)$/.test(e.tagName))) return 'covered';
      }
    }
    return null;
  };

  const startY = scrollY;
  const tops = new Map([...groups.keys()].map(el => [el, el.getBoundingClientRect().top + startY]));
  // Judge style before scrolling anything: scrolling into view also moves text inside clipped boxes.
  const styles = new Map([...groups.keys()].map(el => [el, styleState(el)]));
  const blocks: Capture['blocks'] = [];
  for (const [el, raw] of groups) {
    const text = norm(raw);
    if (count(text) < 4) continue;
    const y = Math.round(tops.get(el)!);
    let state = styles.get(el) as Capture['blocks'][number]['state'] | null;
    if (!state && arg.locked) {
      // The page can't be scrolled, so test where it stands and give up on the rest.
      const r = el.getBoundingClientRect();
      if (r.top >= vh - 10 || r.bottom <= 0) state = 'locked';
      else state = coverAt(el, Math.min(r.left + r.width / 2, vw - 2), Math.min(Math.max(r.top + 8, 1), vh - 2));
    } else if (!state) {
      // Covered only if blocked at both scroll positions: corner widgets block one.
      for (const block of ['center', 'end'] as const) {
        el.scrollIntoView({ block, behavior: 'instant' });
        const r = el.getBoundingClientRect();
        const py = Math.min(Math.max(r.top + Math.min(r.height / 2, 12), 1), vh - 2);
        const got = [0.2, 0.5, 0.8].map(f => coverAt(el, Math.min(Math.max(r.left + r.width * f, 1), vw - 2), py)).filter(Boolean);
        state = got.length >= 2 ? got[0] as 'covered' : null;
        if (!state) break;
      }
    }
    blocks.push({ text, state: state ?? 'visible', y });
  }
  scrollTo({ top: startY, behavior: 'instant' });

  const shown = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 40 && r.height > 20 && s.visibility === 'visible' && s.display !== 'none' && parseFloat(s.opacity) > 0.1; };
  const deepText = (el: Element): string => { let t = (el as HTMLElement).innerText || ''; for (const e of [el, ...el.querySelectorAll('*')]) if (e.shadowRoot) t += ' ' + [...e.shadowRoot.children].map(deepText).join(' '); return t; };
  const fixedRoot = (el: Element) => { for (let e: Element | null = el; e && e !== document.body; e = parentOf(e)) if (/fixed|sticky/.test(getComputedStyle(e).position)) return e; return null; };

  const overlays: Capture['overlays'] = [];
  const within = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap(e => e.shadowRoot ? [e, ...within(e.shadowRoot)] : [e]);
  for (const el of document.body ? within(document.body) : []) {
    const s = getComputedStyle(el);
    if (s.position !== 'fixed' && !(el.tagName === 'DIALOG' && (el as HTMLDialogElement).open)) continue;
    const r = el.getBoundingClientRect();
    const w = Math.min(r.right, vw) - Math.max(r.left, 0), h = Math.min(r.bottom, vh) - Math.max(r.top, 0);
    if (w <= 0 || h <= 0 || w * h < bigArea || !shown(el) || s.pointerEvents === 'none') continue;
    overlays.push({ text: norm(deepText(el)).slice(0, 600), selector: name(el), share: +(w * h / (vw * vh)).toFixed(2) });
    if (overlays.length > 5) break;
  }

  // Prompts: the outermost compact element around each piece of payment wording.
  const prompts: Capture['prompts'] = [];
  const seen = new Set<Element>();
  for (const [el, raw] of groups) {
    if (!kw.test(raw) || !shown(el) || styles.get(el)) continue;
    if (el.closest('header,nav,footer,[role=navigation],[role=banner],[role=contentinfo]') && !fixedRoot(el)) continue;
    let box: Element = el;
    for (let e = parentOf(el); e && e !== document.body && !/^(ARTICLE|MAIN)$/.test(e.tagName); e = parentOf(e)) {
      if (norm(deepText(e)).length > 1200) break;
      box = e;
    }
    if (seen.has(box)) continue;
    seen.add(box);
    const r = box.getBoundingClientRect();
    const text = norm(deepText(box));
    if (r.width * r.height < 20000 || count(text) < 5) continue;
    const root = fixedRoot(el);
    const rr = root?.getBoundingClientRect();
    prompts.push({ text: text.slice(0, 600), selector: name(box), y: Math.round(r.top + scrollY), overlay: !!rr && rr.width * rr.height >= bigArea, area: Math.round(r.width * r.height) });
    if (prompts.length > 14) break;
  }
  return { url: location.href, title: document.title, links: document.links.length, bodyChars: document.body?.innerText.length ?? 0, viewport: vh, blocks, prompts, overlays };
}

/** A cheap reading taken several times a second, to date when the Paywall appears. */
export function sample(): Omit<Sample, 't' | 'phase'> {
  let words = 0;
  for (const p of document.querySelectorAll('p')) {
    const t = p.textContent || '';
    if (t.length < 40) continue;
    const r = p.getBoundingClientRect();
    if (r.height < 2 || r.width < 2) continue;
    let ok = true;
    for (let e: Element | null = p; e && e !== document.body; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (parseFloat(s.opacity) < 0.3 || /blur\((?!0)/.test(s.filter) || s.visibility !== 'visible') { ok = false; break; }
      if (e !== p && /hidden|clip/.test(s.overflowY) && r.top > e.getBoundingClientRect().bottom) { ok = false; break; }
    }
    if (ok) words += t.trim().split(/\s+/).length;
  }
  let overlay = false;
  for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.8]]) {
    for (let e = document.elementFromPoint(innerWidth * fx, innerHeight * fy); e && e !== document.body; e = e.parentElement) {
      const r = e.getBoundingClientRect();
      if (getComputedStyle(e).position === 'fixed' && r.width * r.height > 0.25 * innerWidth * innerHeight) overlay = true;
    }
  }
  const lock = [document.documentElement, document.body].some(e => e && /hidden|clip/.test(getComputedStyle(e).overflowY));
  return { words, overlay, lock };
}

/** Accepts a privacy dialog. Returns the button's label, or null. */
export function acceptConsent(): string | null {
  const known = document.querySelector<HTMLElement>('#onetrust-accept-btn-handler, #didomi-notice-agree-button, .fc-cta-consent, #CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll, .cmpboxbtnyes, .qc-cmp2-summary-buttons button[mode=primary]');
  if (known && known.offsetHeight > 0) { known.click(); return (known.innerText || 'accept').trim().slice(0, 40); }
  const label = /^(aceitar|aceito|aceptar|concordo|concordar|accept|agree|i agree|ok\b|entendi|prosseguir|continuar e fechar|akceptuj|zgadzam|przejd|consent\b|consentir|allow all|permitir|j'accepte|tout accepter|accepter|(?:alle )?akzeptieren|accetta)/i;
  const about = /(cookie|privacidad|privacy|consent|lgpd|rgpd|gdpr|dados pessoais|datos personales|parceiros|prywatno)/i;
  for (const b of document.querySelectorAll<HTMLElement>('button, a[role=button], [role=button], input[type=button], a[href="#"]')) {
    const t = (b.innerText || (b as HTMLInputElement).value || '').trim();
    if (!t || t.length > 45 || !label.test(t) || b.offsetHeight === 0) continue;
    let box: HTMLElement = b;
    for (let i = 0; i < 8 && box.parentElement && box.parentElement !== document.body; i++) { box = box.parentElement; if (about.test(box.innerText || '')) break; }
    const text = box.innerText || '';
    if (text.length > 6000 || !about.test(text)) continue;
    b.click();
    return t.slice(0, 40);
  }
  return null;
}

/** Closes a large dialog the way a reader would. Returns what it pressed, or null. */
export function dismissOverlay(): string | null {
  const close = /^(x|×|✕|✖|fechar|close|cerrar|zamknij|agora não|não, obrigad[oa]|not now|no,? thanks|dispensar|dismiss|pular|skip)$/i;
  const closeAttr = /(^|[\s_-])(close|fechar|dismiss|cerrar)/i;
  // Ads often live in a shadow root, which querySelectorAll doesn't enter.
  const within = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap(e => e.shadowRoot ? [e, ...within(e.shadowRoot)] : [e]);
  for (const o of document.body ? within(document.body) : []) {
    const s = getComputedStyle(o);
    if (s.position !== 'fixed' && !(o.tagName === 'DIALOG' && (o as HTMLDialogElement).open)) continue;
    const r = o.getBoundingClientRect();
    if (r.width * r.height < 0.1 * innerWidth * innerHeight || s.visibility !== 'visible') continue;
    /** An icon with no name, in a corner at the top of its dialog. */
    const inCorner = (b: Element, at: DOMRect) => {
      if (at.width > 64 || at.height > 64 || !b.querySelector('svg, img')) return false;
      for (let e = b.parentElement; e; e = e === o ? null : e.parentElement) {
        const d = e.getBoundingClientRect();
        if (d.width >= 200 && d.height >= 100) return at.top - d.top < 60 && (d.right - at.right < 60 || at.left - d.left < 60);
      }
      return false;
    };
    for (const b of within(o)) {
      if (!b.matches('button, a, [role=button], [aria-label], [class*=close i], [class*=fechar i]')) continue;
      const br = b.getBoundingClientRect();
      if (br.width < 6 || br.height < 6 || br.width > 400 || br.height > 120 || getComputedStyle(b).visibility !== 'visible') continue;
      const href = b.getAttribute('href');
      if (href && !/^(#|javascript:)/.test(href)) continue;
      const text = (b.innerText || '').trim();
      const attr = [b.getAttribute('aria-label'), b.getAttribute('title'), typeof b.className === 'string' ? b.className : '', b.id].join(' ');
      if (close.test(text) || (text.length < 3 && closeAttr.test(attr)) || (!text && b.matches('button, [role=button]') && !b.getAttribute('aria-label') && inCorner(b, br))) { b.click(); return `close: ${text || attr.trim().slice(0, 40) || 'icon'}`; }
    }
  }
  return null;
}

/** Presses a free "read more" button, which clips text without being a Paywall. */
export function expandArticle(prompt: string): string | null {
  const more = /^(ler|leia|ver|mostrar|continuar|continue) (mais|lendo|a ler|lendo a mat[ée]ria|mat[ée]ria completa|tudo)$|^(read|show|see) (more|(the )?(full|whole) (article|story)|the rest)$|^(continue|keep) reading( the (full|whole|rest of the)( article| story)?)?$|^(leer|ver|seguir) (m[áa]s|leyendo)$/i;
  for (const b of document.querySelectorAll<HTMLElement>('button, [role=button], a[href^="#"], a:not([href])')) {
    const t = (b.innerText || '').trim();
    if (!more.test(t) || b.offsetHeight === 0) continue;
    // Its own label may read like a prompt, so judge only what is around it.
    if (new RegExp(prompt, 'i').test((b.parentElement?.innerText || '').replace(b.innerText, '').slice(0, 400))) continue;
    b.click();
    return `expand: ${t}`;
  }
  return null;
}
