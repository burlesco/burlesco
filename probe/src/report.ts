// The findings as Markdown, for a person to read.
import { sizeOf, type GenreFinding, type PublicationFinding } from './findings.ts';

const allowance = ({ allowance: a, triggers }: GenreFinding) =>
  a.countedBy === 'server' ? 'counted by the server, across sessions' : a.free !== null || a.atMost !== null ? sizeOf(a)
    : triggers.some(t => t.kind === 'allowance') ? 'varies'
    : triggers.some(t => t.kind === 'inconclusive') ? 'unknown'
    : triggers.some(t => t.kind === 'every-article') ? 'none'
      : a.atLeast ? `none reached in ${a.atLeast} articles` : 'not measured';
const list = (xs: string[]) => xs.length ? xs.join(', ') : '-';
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ');

export function report(p: PublicationFinding): string {
  const out = [`## ${p.publication}`, '', `Paywall: **${p.paywall}**. Vendor: ${list(p.vendors)}.`, ''];
  if (p.movedTo.length) out.push(`It has moved to ${p.movedTo.join(', ')}.`, '');
  if (!p.genres.length) return [...out, 'No article was visited, so nothing can be said.', ''].join('\n');
  out.push('| | ' + p.genres.map(g => g.genre).join(' | ') + ' |', '| --- |' + p.genres.map(() => ' --- |').join(''));
  const row = (name: string, f: (g: GenreFinding) => string) => out.push(`| ${name} | ${p.genres.map(g => cell(f(g))).join(' | ')} |`);
  row('Paywall', g => g.paywall === 'yes' ? `yes, ${g.kind}` : g.paywall);
  row('Articles', g => Object.entries(g.mix).filter(([, n]) => n).map(([v, n]) => `${n} ${v}`).join(', '));
  row('Trigger', g => list(g.triggers.map(t => `${t.kind} (${t.detail})`)));
  row('Allowance', allowance);
  row('Appears', g => list(g.moments));
  row('Concealment', g => list(g.concealments));
  row('Releases', g => list(g.releases.map(r => `${r.name} ${r.worked}/${r.tried}`)));
  row('Asks for', g => list(g.asks));
  row('Says', g => g.promptText ? `"${g.promptText}"` : '-');
  row('Confidence', g => g.confidence);
  row('Notes', g => list(g.notes));
  out.push('', '| Verdict | Genre | Blocked | Why | Visits | Article |', '| --- | --- | --- | --- | --- | --- |');
  for (const a of p.articles) out.push(`| ${a.verdict} | ${a.genre} | ${a.blockedWhen ?? '-'} | ${cell(list(a.why))} | ${a.visits.map(v => v.id.split('-')[0]).join(', ')} | [${cell(a.title.slice(0, 60)) || 'untitled'}](${a.url}) |`);
  return out.join('\n') + '\n';
}
