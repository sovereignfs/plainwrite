import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/** Folders a checkout holds that are no part of a repository's content. */
const SKIPPED = new Set(['.git', 'node_modules', 'dist', '.astro']);

/**
 * The files of a folder on this machine, as the fake GitHub takes a repository's first commit: a checkout of a real site, to list and read
 * it as Plainwrite will, without its content ever being committed here.
 */
export function filesOf(folder: string, prefix = ''): Record<string, Buffer> {
  const out: Record<string, Buffer> = {};
  for (const name of readdirSync(path.join(folder, prefix))) {
    if (SKIPPED.has(name)) continue;
    const relative = prefix ? `${prefix}/${name}` : name;
    if (statSync(path.join(folder, relative)).isDirectory()) {
      Object.assign(out, filesOf(folder, relative));
    } else out[relative] = readFileSync(path.join(folder, relative));
  }
  return out;
}
