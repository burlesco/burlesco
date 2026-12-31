// Saved evidence: one gzipped JSON file per visit, in the order made.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Visit } from './types.ts';

export function saveVisit(dir: string, v: Visit) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${v.id}.json.gz`), gzipSync(JSON.stringify(v)));
}
export const loadVisits = (dir: string): Visit[] => readdirSync(dir).filter(f => f.endsWith('.json.gz')).sort()
  .map(f => JSON.parse(gunzipSync(readFileSync(join(dir, f))).toString()) as Visit);

/** How a run was made, and which Publications' homepages redirected to another host. The address matters because some Publications count articles per IP. */
export type Run = { startedAt: string; address: string | null; articles: number; sequence: number; movedTo: Record<string, string> };
export const saveRun = (dir: string, run: Run) => writeFileSync(join(dir, 'run.json'), JSON.stringify(run, null, 2));
/** Runs made before run.json existed have none. */
export const loadRun = (dir: string): Partial<Run> => existsSync(join(dir, 'run.json')) ? JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8')) : {};

/** The public IP address the Publications see, or null when it can't be found out. */
export async function publicAddress(): Promise<string | null> {
  try {
    const r = await fetch('https://api.ipify.org', { signal: AbortSignal.timeout(5000) });
    return r.ok ? (await r.text()).trim() : null;
  } catch { return null; }
}
