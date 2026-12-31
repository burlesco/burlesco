// A made-up Publication with every kind of Paywall, served locally. Each path's Paywall
// is known, so the probe's verdicts can be checked against the truth.
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

const WORDS = 'governo cidade projeto conselho mercado escola hospital estrada energia produtor família bairro orçamento relatório pesquisa imposto reforma transporte floresta indústria empresa sindicato tribunal prefeito câmara senado região litoral fronteira colheita safra rebanho exportação moeda crédito dívida reserva inflação emprego salário'.split(' ');
/** Deterministic prose, different for every seed. */
export function prose(seed: string, paragraphs = 14): string[] {
  let h = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const next = () => { h = (Math.imul(h, 1664525) + 1013904223) >>> 0; return (h >>> 8) % WORDS.length; };
  return Array.from({ length: paragraphs }, () => Array.from({ length: 45 }, () => WORDS[next()]).join(' ') + '.');
}

type Page = { head?: string; body: string; status?: number; ld?: Record<string, unknown> };
type Case = (id: string, req: IncomingMessage) => Page;
const ps = (id: string, n?: number) => prose(id, n).map(p => `<p>${p}</p>`).join('\n');
const article = (id: string, inner = ps(id)) => `<article><h1>Título ${id}</h1><div id="text">${inner}</div></article>`;
const OFFER = '<h2>Continue lendo esta matéria</h2><p>Conteúdo exclusivo para assinantes. Assine agora por R$ 1,90 no primeiro mês e tenha acesso ilimitado.</p><button>Assine já</button>';
const MODAL = `<div class="wall" style="position:fixed;inset:0;background:#fffffff5;z-index:99;padding:100px">${OFFER}</div>`;
/** A subscription ad anyone can close. Not a Paywall, even on top of one. */
const promo = (n: number) => `<div id="promo${n}" style="position:fixed;inset:0;z-index:${100 + n};background:#fffffff5;padding:120px"><h2>Verão ${n} com o Jornal</h2><p>Um ano por R$ 1,90 por mês. Assine agora e aproveite.</p><button aria-label="fechar" style="width:24px;height:24px" onclick="this.parentElement.remove()"></button></div>`;
const inShadow = (html: string) => `<div id="host"></div><script>document.getElementById('host').attachShadow({ mode: 'open' }).innerHTML = ${JSON.stringify(html)};</script>`;
const INLINE = `<section class="offer" style="padding:40px;height:260px;background:#eee">${OFFER}</section>`;
const cookie = (req: IncomingMessage) => req.headers.cookie ?? '';
const googlebot = (req: IncomingMessage) => /googlebot/i.test(req.headers['user-agent'] ?? '');
/** What `allowance-ip` has served, whoever asked. */
let serverCount = 0;

const removeText = `document.querySelectorAll('#text p').forEach((p, i) => { if (i > 0) p.remove(); }); document.querySelector('#text').insertAdjacentHTML('afterend', ${JSON.stringify(INLINE)});`;
const count = (store: string) => store === 'cookie'
  ? `const n = +(/n=(\\d+)/.exec(document.cookie)?.[1] ?? 0) + 1; document.cookie = 'n=' + n + ';path=/';`
  : `const n = +(localStorage.n ?? 0) + 1; localStorage.n = n;`;

/** A newsletter pop-up; its close button is an icon with no name. */
const signUp = (close: string) => `<div id="nl" style="position:fixed;inset:0;background:#000c;z-index:9"><div style="background:#fff;margin:150px;padding:50px;position:relative">${close}<p>Cadastre-se na nossa newsletter e receba as principais notícias do dia no seu e-mail.</p><input type="email"><button>Quero receber</button></div></div>`;
const ICON = `<button style="position:absolute;top:10px;right:10px;width:24px;height:24px" onclick="document.getElementById('nl').remove()"><svg width="16" height="16"><path d="M0 0L16 16"/></svg></button>`;

export const CASES: Record<string, Case> = {
  open: id => ({ body: article(id) }),
  // Ads come and go while the page is being read.
  'open-ads': id => ({ body: `${article(id)}<script>setInterval(() => { document.querySelector('iframe')?.remove(); const f = document.createElement('iframe'); f.srcdoc = '<p>anúncio</p>'; document.body.append(f); }, 40)</script>` }),
  // Declared as paid, readable to the end, with an offer after it.
  'open-paid-offer': id => ({ body: article(id, ps(id, 20)) + INLINE, ld: { isAccessibleForFree: false, wordCount: 900 } }),
  // A closed summary at the top, and an embedded post that never loaded.
  'open-gaps': id => ({ body: article(id, `<div style="display:none"><p>${prose(id + 'resumo', 2).join(' ')}</p></div>${ps(id)}`).replace(/(<p>[^<]*<\/p>\n){2}/, m => `${m}<blockquote style="display:none">${prose(id + 'post', 1)}</blockquote><blockquote class="twitter-tweet">${prose(id + 'tweet', 2).join(' ')}</blockquote>`) }),
  short: id => ({ body: article(id, ps(id, 4)) }),
  // Traps: none of these keep text from the reader.
  'open-prompt': id => ({ body: `<header><a>Assine</a> <a>Já é assinante? Entre com sua conta</a></header>${article(id)}<section style="height:220px;padding:20px">Assine nossa newsletter e receba conteúdo exclusivo para assinantes toda manhã.</section>` }),
  // Declares every article as paid, and sells electronic signatures below them.
  'open-mislabelled': id => ({ body: `${article(id)}<section style="height:260px;padding:20px"><p>Assinatura digital: o que é e como fazer. Compare as melhores plataformas de assinatura eletrônica de 2026.</p></section><section style="height:260px;padding:20px"><p>Assine documentos pelo celular em segundos. Patrocinado por Assina Fácil</p></section>`, ld: { isAccessibleForFree: false } }),
  'open-newsletter': id => ({ body: `${article(id)}<div id="nl" style="position:fixed;inset:0;background:#000c"><div style="background:#fff;margin:150px;padding:50px"><p>Receba as notícias do dia na sua caixa de entrada, sem custo nenhum.</p><button aria-label="Fechar" onclick="document.getElementById('nl').remove()">×</button></div></div>` }),
  'open-sign-up': id => ({ body: article(id) + signUp(ICON) }),
  // The menu button in the header has no name either, and comes before the pop-up.
  'open-sign-up-menu': id => ({ body: `<header style="position:fixed;top:0;left:0;right:0;height:210px;background:#fff"><button style="position:absolute;top:10px;left:10px;width:24px;height:24px" onclick="document.getElementById('menu').hidden=false"><svg width="16" height="16"><path d="M0 0L16 0"/></svg></button></header><div id="menu" hidden style="position:fixed;inset:0;background:#fff;z-index:20;padding:100px"><p>Assine o jornal. Já é assinante? Faça login na sua conta.</p></div>${article(id)}${signUp(ICON)}` }),
  'open-expander-english': id => ({ body: `${article(id).replace('id="text"', 'id="text" style="max-height:300px;overflow:hidden"')}<button style="width:640px;height:60px" onclick="document.getElementById('text').style.maxHeight='none';this.remove()">Continue reading the full story</button>` }),
  'open-consent': id => ({ body: `${article(id)}<div id="ck" style="position:fixed;inset:0;background:#fff;padding:150px"><p>Usamos cookies para melhorar a sua experiência. Leia a política de privacidade.</p><button onclick="document.getElementById('ck').remove()">Aceitar todos</button></div>` }),
  'open-expander': id => ({ body: `${article(id).replace('id="text"', 'id="text" style="max-height:300px;overflow:hidden"')}<button onclick="document.getElementById('text').style.maxHeight='none';this.remove()">Leia mais</button>` }),
  'open-promos': id => ({ body: article(id) + promo(1) + inShadow(promo(2)) }),
  // From the third article on, a large prompt that covers nothing the reader can't
  // scroll away from it. Only the long articles show that it is just an ad.
  'open-brief-prompt': id => ({ body: `${article(id, ps(id, /[13579]$/.test(id) ? 14 : 3))}<div style="height:900px"></div><script>${count('cookie')} if (n > 2) document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(`<div style="position:fixed;bottom:0;left:0;right:0;height:35%;background:#44c">${OFFER}</div>`)});</script>` }),
  // Nothing can be concluded from these.
  'brief-offer': id => ({ body: article(id, ps(id, 3)) + INLINE }),
  'teaser-long': id => ({ body: article(id, ps(id, 6)) + INLINE }),
  'stuck-sign-up': id => ({ body: article(id) + signUp('') }),
  'stuck-consent': id => ({ body: `${article(id)}<div style="position:fixed;inset:0;background:#fff;padding:150px"><p>Usamos cookies e dados pessoais. Configure a sua privacidade para seguir.</p><button>Gerenciar opções</button></div>` }),
  bot: () => ({ status: 403, body: '<title>Just a moment...</title><p>Verify you are human</p>' }),
  // A brief that is complete, over the same offer every article ends with.
  brief: id => ({ body: article(id, ps(id, 1)) + INLINE, ld: { isAccessibleForFree: true } }),
  // Overlays.
  modal: id => ({ body: article(id) + MODAL }),
  'modal-lock': id => ({ head: '<style>html,body{height:100%;overflow:hidden}</style>', body: `${article(id)}<div style="position:fixed;bottom:0;left:0;right:0;height:45%;background:#fff">${OFFER}</div>` }),
  blur: id => ({ body: article(id).replace('id="text"', 'id="text" style="filter:blur(6px)"') + INLINE }),
  clip: id => ({ body: article(id).replace('id="text"', 'id="text" style="max-height:220px;overflow:hidden"') + INLINE }),
  fade: id => ({ body: article(id, ps(id).replace(/<p>/g, (m, at) => at ? '<p style="opacity:.05">' : m)) + INLINE }),
  hide: id => ({ body: article(id, ps(id).replace(/<p>/g, (m, at) => at ? '<p style="display:none">' : m)) + INLINE }),
  'promo-on-top': id => ({ body: CASES.hide(id, null as never).body + inShadow(promo(1)) }),
  // Text removed, or sent but never shown.
  removal: id => ({ body: `${article(id)}<script>${removeText}</script>` }),
  // A line of the article is repeated further down, below the prompt.
  'removal-stray': id => ({ body: `${article(id)}<div style="height:900px"></div><aside><p>${prose(id)[3]}</p></aside><script>${removeText}</script>` }),
  delay: id => ({ body: `${article(id)}<script>setTimeout(() => { ${removeText} }, 1800)</script>` }),
  scroll: id => ({ body: `${article(id)}<script>addEventListener('scroll', () => { ${removeText} }, { once: true })</script>` }),
  unrendered: id => ({ body: `${article(id, ps(id, 1))}${INLINE}<script>window.__STATE__ = ${JSON.stringify({ article: { headline: `Título ${id}`, components: prose(id).map(html => ({ type: 'text', html })) } })}</script>` }),
  // The Paywall script is recognisable, and blocking it keeps the page open.
  vendor: id => ({ body: `${article(id)}<script src="/static/paywall.js"></script>` }),
  // The server holds the text back.
  hard: id => ({ body: article(id, ps(id, 1)) + INLINE, ld: { isAccessibleForFree: false } }),
  'hard-register': id => ({ body: `${article(id, ps(id, 1))}<section style="padding:40px;height:260px"><h2>Cadastre-se grátis para continuar</h2><p>Crie sua conta gratuita e leia este conteúdo completo. Já tem cadastro? Faça login.</p></section>`, ld: { isAccessibleForFree: false } }),
  referer: (id, req) => /google/.test(req.headers.referer ?? '') ? { body: article(id) } : { body: article(id, ps(id, 1)) + INLINE, ld: { isAccessibleForFree: false } },
  googlebot: (id, req) => googlebot(req) ? { body: article(id) } : { body: article(id, ps(id, 1)) + INLINE, ld: { isAccessibleForFree: false } },
  // Under the offer there is only a teaser: blocking the script shows where it stops.
  'hard-overlaid': id => ({ body: `${article(id, ps(id, 2))}${INLINE}<script src="/static/paywall-modal.js"></script>`, ld: { isAccessibleForFree: false } }),
  // The same script over a brief that is all there, and an offer nothing can lift off one.
  'brief-overlaid': id => ({ body: `${article(id, ps(id, 3))}<script src="/static/paywall-modal.js"></script>` }),
  // Only a teaser arrives, and blocking the script takes away the one sign of it.
  'teaser-unmarked': id => ({ body: `${article(id, ps(id, 3))}<script src="/static/paywall-modal.js"></script>`, ld: { isAccessibleForFree: false } }),
  'brief-unclear': id => ({ body: article(id, ps(id, 3)) + MODAL }),
  // Allowances of three articles, counted in different places.
  'allowance-cookie': id => ({ body: `${article(id)}<script>${count('cookie')} if (n > 3) { ${removeText} }</script>` }),
  'allowance-storage': id => ({ body: `${article(id)}<script>${count('storage')} if (n > 3) { ${removeText} }</script>` }),
  // Interrupts the third article only.
  'allowance-once': id => ({ body: `${article(id)}<script>${count('cookie')} if (n === 3) { ${removeText} }</script>` }),
  'allowance-server': (id, req) => { const n = +(/s=(\d+)/.exec(cookie(req))?.[1] ?? 0) + 1; return n > 3 ? { body: article(id, ps(id, 1)) + INLINE, head: `<script>document.cookie='s=${n};path=/'</script>` } : { body: article(id), head: `<script>document.cookie='s=${n};path=/'</script>` }; },
  'allowance-ip': id => ++serverCount > 6 ? { body: article(id, ps(id, 1)) + INLINE } : { body: article(id) },
  // An earlier visitor from this address has already read them all.
  'allowance-spent': id => ({ body: article(id, ps(id).replace(/<p>/g, (m, at) => at ? '<p style="display:none">' : m)) + INLINE.replace('Continue lendo esta matéria', 'Você atingiu seu limite de matérias livres') }),
  // Only some articles are paid, and they say so.
  mixed: id => /[02468]$/.test(id) ? { body: `${article(id)}<script>${removeText}</script>`, ld: { isAccessibleForFree: false } } : { body: article(id), ld: { isAccessibleForFree: true } },
};

export async function serve() {
  const server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname;
    if (path === '/static/paywall.js') { res.setHeader('content-type', 'text/javascript'); return void res.end(removeText); }
    if (path === '/static/paywall-modal.js') { res.setHeader('content-type', 'text/javascript'); return void res.end(`document.querySelectorAll('#text p').forEach(p => p.remove()); document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(MODAL)});`); }
    const [, kind, section, id] = path.split('/');
    const make = CASES[kind];
    if (!make || !id) { res.statusCode = 404; return void res.end('not found'); }
    const key = `${kind}-${section}-${id}`;
    const page = make(key, req);
    const links = Array.from({ length: 15 }, (_, i) => `<a href="/${kind}/${section}/${i}">Outra notícia número ${i}</a>`).join(' ');
    const ld = JSON.stringify({ '@type': section === 'opiniao' ? 'OpinionNewsArticle' : 'NewsArticle', headline: `Título ${key}`, ...page.ld });
    res.statusCode = page.status ?? 200;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(page.status ? page.body : `<!doctype html><html><head><title>Título ${key}</title><meta property="og:type" content="article"><script type="application/ld+json">${ld}</script>${page.head ?? ''}</head><body style="margin:0;font:18px/1.6 serif"><nav>${links}</nav>${page.body}<footer>${links}</footer></body></html>`);
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { origin, close: () => { server.closeAllConnections(); return new Promise<void>(r => server.close(() => r())); } };
}
