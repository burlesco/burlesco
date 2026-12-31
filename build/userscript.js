// The userscript generator: one self-contained burlesco.user.js for
// Tampermonkey.
import { publicationsFor, hasTechniques } from './techniques.js';
import { indent } from './page-code.js';
import { statementsAt, guarded } from './page-placement.js';
import * as pageHelpers from './runtime.js';
import { unique } from './lists.js';

const LATEST =
  'https://github.com/burlesco/burlesco/releases/latest/download/burlesco.user.js';

const NOTE = '// Atenção:      Caso algum site não funcione logo após a instalação, ' +
  'limpe o cache do navegador.';

// A Publication is in the userscript when it has Techniques there, or a userscript
// section, even an empty one: that Publication only gets its @match.
const inUserscript = rule =>
  rule.userscript !== undefined || hasTechniques(rule, 'userscript');

export function userscript(rules, { version }) {
  const publications = publicationsFor(rules.filter(inUserscript), 'userscript');
  const blocks = publications.map(publicationBlock).filter(Boolean);
  const helpers = Object.values(pageHelpers).map(fn => fn.toString());
  return [header(publications, version), ...blocks, ...helpers].join('\n\n') + '\n';
}

// One Publication's page code, behind its host check. Start code runs as soon as
// the script does, which is before the Publication's own scripts (@run-at
// document-start); idle code waits for the page.
function publicationBlock({ rule, techniques }) {
  const body = statementsAt(techniques, 'start');
  const idle = statementsAt(techniques, 'idle');
  if (idle.length) body.push(`onIdle(() => {\n${indent(idle.join('\n'), 2)}\n});`);
  return body.length ? guarded(rule, body) : null;
}

function header(publications, version) {
  const matches = unique(publications.flatMap(s => s.rule.matches));
  const connect = unique(publications.flatMap(s => s.techniques.connect));
  const grants = ['GM_webRequest', ...usedGrants(publications)];

  const fields = [
    ['name', 'Burlesco'],
    ['namespace', 'https://burles.co/'],
    ['version', version],
    ['description', 'Leia notícias sem ser assinante, burle o paywall'],
    ['author', 'rodorgas & AugustoResende'],
    ['supportURL', 'https://burles.co'],
    ['updateURL', LATEST],
    ['downloadURL', LATEST],
    ['icon', 'https://raw.githubusercontent.com/burlesco/site/master/logo_semfundo.png'],
    ...grants.map(g => ['grant', g]),
    ...connect.map(host => ['connect', host]),
    ...matches.map(m => ['match', m]),
    // Tampermonkey 5.2+ on Chrome (MV3) ignores this; Firefox still honours it.
    ['webRequest', JSON.stringify(webRequest(publications))],
    ['run-at', 'document-start'],
    ['noframes', ''],
  ];
  const lines = fields.map(([tag, value]) => `// @${tag.padEnd(12)} ${value}`.trimEnd());
  // Today's header carries this note, not a tag, right after @icon.
  lines.splice(fields.findIndex(([tag]) => tag === 'icon') + 1, 0, NOTE);
  return ['// ==UserScript==', ...lines, '// ==/UserScript=='].join('\n');
}

// Tampermonkey selectors have no request types: a block covers every type.
// A block several Publications share (a vendor's script) is listed once.
function webRequest(publications) {
  const items = publications.flatMap(s => s.techniques.blockRequests).flatMap(b =>
    b.urls.map(url => ({
      selector: b.except.length
        ? { include: url, exclude: b.except.length === 1 ? b.except[0] : b.except }
        : url,
      action: 'cancel',
    })));
  const seen = new Set();
  return items.filter(item => {
    const key = JSON.stringify(item);
    return !seen.has(key) && seen.add(key);
  });
}

// The GM_ APIs that privileged code calls, so each one is granted.
function usedGrants(publications) {
  const names = publications.flatMap(s =>
    [...s.techniques.privilegedStart, ...s.techniques.privilegedIdle]
      .flatMap(fn => fn.toString().match(/\bGM_\w+/g) ?? []));
  return unique(names).filter(name => name !== 'GM_webRequest').sort();
}
