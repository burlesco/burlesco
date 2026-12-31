// The data Publications put in their pages' scripts, whatever the framework.

function parseJsonish(text: string): unknown {
  try { return JSON.parse(text); } catch { /* maybe an assignment */ }
  const m = text.match(/^[^={]*?=\s*("[\s\S]*"|\{[\s\S]*\}|\[[\s\S]*\])\s*;?[\s\S]{0,40}$/);
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]);
    if (typeof v !== 'string') return v;
    try { return JSON.parse(v); } catch { return JSON.parse(decodeURI(v)); }
  } catch { return null; }
}

/** Where the JSON value starting at `from` ends, or -1. */
function endOfJson(text: string, from: number): number {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    if (c === '"') { for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === '\\') i++; }
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) return i + 1;
  }
  return -1;
}

/** Every JSON value a script assigns or passes to a function, such as Arc's `Fusion.globalContent={…}`. */
function jsonIn(script: string): unknown[] {
  const out: unknown[] = [];
  const start = /[=(,]\s{0,9}(?=[{[]\s{0,99}["{[\d])/g;
  // A script that is code rather than data has many starts and no JSON.
  for (let m = start.exec(script), misses = 0; m && misses < 50; m = start.exec(script)) {
    const from = m.index + m[0].length, to = endOfJson(script, from);
    try { out.push(JSON.parse(script.slice(from, to))); start.lastIndex = to; } catch { misses++; }
  }
  return out;
}

/** An element as React sends it: ["$", "p", null, { children: "…" }]. */
export const isElement = (v: unknown[]) => v[0] === '$' && typeof v[1] === 'string';

/** Next.js sends the page as rows of `id:json`, cut into chunks at any point. */
function nextRows(scripts: string[]): unknown[] {
  const chunks = scripts.filter(s => s.includes('__next_f')).flatMap(jsonIn).filter(v => Array.isArray(v) && typeof v[1] === 'string') as [number, string][];
  return chunks.map(c => c[1]).join('').split('\n').flatMap(row => {
    const json = row.replace(/^[\da-f]{0,8}:[A-Z]{0,2}/i, '');
    try { return [JSON.parse(json)]; } catch { return [json.replace(/^[\da-f]{1,8},/i, '')]; }
  });
}

export function pageData(scripts: string[]): unknown[] {
  const whole = scripts.filter(s => s.length > 1000 && !s.includes('__next_f')).flatMap(s => { const v = parseJsonish(s.trim()); return v ? [v] : jsonIn(s); });
  const rows = nextRows(scripts);
  return rows.length ? [...whole, ...rows] : whole;
}
