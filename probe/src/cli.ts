// npm run probe -- <homepage | name>... [--articles 4] [--sequence 8] [--parallel 3] [--headed] [--out dir]
// npm run analyse -- <run>             judges saved visits again, offline
// npm run compare -- <run> <run>       what two runs agree on, offline
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { analyse } from './analyse.ts';
import { Prober } from './browser.ts';
import { compareRuns } from './compare.ts';
import { discover } from './discover.ts';
import { DEFAULT_PLAN, investigate } from './experiment.ts';
import type { PublicationFinding } from './findings.ts';
import { plainHost } from './hosts.ts';
import { report } from './report.ts';
import { loadRun, loadVisits, publicAddress, saveRun, saveVisit, type Run } from './store.ts';
import type { Visit } from './types.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    analyse: { type: 'boolean', default: false }, compare: { type: 'boolean', default: false }, headed: { type: 'boolean', default: false },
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

/** Judges both runs with today's code, whatever judged them when they were made. */
function judgeAgain(dir: string) {
  const names = readdirSync(dir).filter(n => existsSync(join(dir, n, 'visits')));
  if (!names.length) throw new Error(`${dir} holds no visits: give the folder of a whole run`);
  return names.map(n => analyse(n, loadVisits(join(dir, n, 'visits')), loadRun(dir).movedTo[n]));
}

if (!positionals.length) {
  console.error(`Usage: npm run probe -- <homepage URL or name>...\nNames: ${Object.keys(known).join(', ')}`);
  process.exitCode = 1;
} else if (values.analyse) {
  if (positionals.length !== 1) throw new Error('--analyse takes one run');
  write(positionals[0], judgeAgain(positionals[0]));
} else if (values.compare) {
  if (positionals.length !== 2) throw new Error('--compare takes two runs');
  const [a, b] = positionals.map(dir => ({ ...loadRun(dir), findings: judgeAgain(dir) }));
  console.log(compareRuns(a, b));
} else {
  const publications = positionals.map(p => {
    if (known[p]) return { name: p, home: known[p] };
    if (/^https?:\/\//.test(p)) return { name: plainHost(p), home: p };
    throw new Error(`Unknown Publication "${p}": give its homepage URL, or add it to publications.json`);
  });
  const dir = values.out ?? join('results', new Date().toISOString().slice(0, 19).replace(/:/g, '-'));
  const plan = { ...DEFAULT_PLAN, articles: count('articles'), sequence: count('sequence') };
  const parallel = count('parallel');
  // Old visits in there would be analysed together with the new ones.
  if (existsSync(dir) && readdirSync(dir).length) throw new Error(`${dir} already holds a run: choose another --out`);
  mkdirSync(dir, { recursive: true });
  const run: Run = { startedAt: new Date().toISOString(), address: await publicAddress(), articles: plan.articles, sequence: plan.sequence, movedTo: {} };
  saveRun(dir, run);
  const findings: PublicationFinding[] = [];
  const work = async () => {
    for (let next = publications.shift(); next; next = publications.shift()) {
      const { name, home } = next;
      const log = (s: string) => console.log(`[${name}] ${s}`);
      mkdirSync(join(dir, name, 'shots'), { recursive: true });
      mkdirSync(join(dir, name, 'visits'), { recursive: true });
      // A browser each, so a crash or a slow Publication affects one Publication only.
      // Whatever was seen before a crash is still analysed.
      const visits: Visit[] = [];
      let prober: Prober | undefined;
      try {
        const { articles, trail, movedTo } = await discover(home, plan.sequence + plan.articles);
        log(`found ${articles.length} articles (${trail.join('; ')})`);
        if (movedTo) { run.movedTo[name] = movedTo; saveRun(dir, run); }
        prober = await Prober.launch({ headless: !values.headed });
        await investigate(prober, articles, plan, { screenshots: join(dir, name, 'shots'), log, keep: v => { visits.push(v); saveVisit(join(dir, name, 'visits'), v); } });
      } catch (e) { log(`stopped early: ${e}`); process.exitCode = 1; } finally { await prober?.close(); }
      findings.push(analyse(name, visits, run.movedTo[name]));
    }
  };
  await Promise.all(Array.from({ length: parallel }, work));
  write(dir, findings);
}
