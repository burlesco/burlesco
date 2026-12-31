// Saved evidence: one gzipped JSON file per visit, in the order made.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Visit } from './types.ts';

export function saveVisit(dir: string, v: Visit) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${v.id}.json.gz`), gzipSync(JSON.stringify(v)));
}
export const loadVisits = (dir: string): Visit[] => readdirSync(dir).filter(f => f.endsWith('.json.gz')).sort()
  .map(f => JSON.parse(gunzipSync(readFileSync(join(dir, f))).toString()) as Visit);
