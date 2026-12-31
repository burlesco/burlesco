// npm run probe -- <homepage | name>... [--articles 4] [--sequence 8] [--headed] [--out dir]
// npm run analyse -- <results dir>     analyses saved evidence again, offline
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { analyse, type PublicationFinding } from './analyse.ts';
import { Prober } from './browser.ts';
import { discover } from './discover.ts';
import { DEFAULT_PLAN, investigate } from './experiment.ts';
import { report } from './report.ts';
import { loadVisits, saveVisit } from './store.ts';
import type { Visit } from './types.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    analyse: { type: 'boolean', default: false }, headed: { type: 'boolean', default: false },
    articles: { type: 'string', default: String(DEFAULT_PLAN.articles) }, sequence: { type: 'string', default: String(DEFAULT_PLAN.sequence) },
    parallel: { type: 'string', default: '3' }, out: { type: 'string' },
  },
});
const known: Record<string, string> = JSON.parse(readFileSync(new URL('../publications.json', import.meta.url), 'utf8'));

const count = (name: 'articles' | 'sequence' | 'parallel') => {
  const n = Number(values[name]);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} takes a whole number from 1 up, not "${values[name]}"`);
  return n;
};

function write(dir: string, findings: PublicationFinding[]) {
  for (const f of findings) writeFileSync(join(dir, f.publication, 'findings.json'), JSON.stringify(f, null, 2));
  const text = findings.map(report).join('\n');
  writeFileSync(join(dir, 'report.md'), text);
  console.log('\n' + text + `\nSaved in ${dir}`);
}

if (!positionals.length) {
  console.error(`Usage: npm run probe -- <homepage URL or name>...\nNames: ${Object.keys(known).join(', ')}`);
  process.exitCode = 1;
} else if (values.analyse) {
  const dir = positionals[0];
  const names = readdirSync(dir).filter(n => existsSync(join(dir, n, 'visits')));
  write(dir, names.map(n => analyse(n, loadVisits(join(dir, n, 'visits')))));
} else {
  const targets = positionals.map(p => {
    if (known[p]) return { name: p, home: known[p] };
    if (/^https?:\/\//.test(p)) return { name: new URL(p).hostname.replace(/^www\./, ''), home: p };
    throw new Error(`Unknown Publication "${p}": give its homepage URL, or add it to publications.json`);
  });
  const dir = values.out ?? join('results', new Date().toISOString().slice(0, 19).replace(/:/g, '-'));
  const plan = { ...DEFAULT_PLAN, articles: count('articles'), sequence: count('sequence') };
  const parallel = count('parallel');
  // Old visits in there would be analysed together with the new ones.
  if (existsSync(dir) && readdirSync(dir).length) throw new Error(`${dir} already holds a run: choose another --out`);
  const findings: PublicationFinding[] = [];
  const work = async () => {
    for (let t = targets.shift(); t; t = targets.shift()) {
      const { name, home } = t;
      const log = (s: string) => console.log(`[${name}] ${s}`);
      mkdirSync(join(dir, name, 'shots'), { recursive: true });
      mkdirSync(join(dir, name, 'visits'), { recursive: true });
      // A browser each, so a crash or a slow site affects one Publication only.
      // Whatever was seen before a crash is still analysed.
      const visits: Visit[] = [];
      let prober: Prober | undefined;
      try {
        const { articles, trail } = await discover(home, plan.sequence + plan.articles);
        log(`found ${articles.length} articles (${trail.join('; ')})`);
        prober = await Prober.launch({ headless: !values.headed });
        await investigate(prober, articles, plan, { screenshots: join(dir, name, 'shots'), log, keep: v => { visits.push(v); saveVisit(join(dir, name, 'visits'), v); } });
      } catch (e) { log(`stopped early: ${e}`); process.exitCode = 1; } finally { await prober?.close(); }
      findings.push(analyse(name, visits));
    }
  };
  await Promise.all(Array.from({ length: parallel }, work));
  write(dir, findings);
}
