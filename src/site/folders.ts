import { parse as parseYaml } from 'yaml';
import type { TreeFile } from '../provider/types';
import type { Field } from './schema';

/**
 * Collections from a site's folders of Markdown files and the frontmatter their entries share (DESIGN.md §6.3), for a site whose content
 * config cannot be read or that has none. Pure: the files it asks to be read are named, and given back to it.
 */
export const MOST_FOLDERS = 10;
export const MOST_SAMPLES = 8;
const LARGEST_ENTRY = 256 * 1024;
const NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
/** Folders that hold no entries of a site's. */
const NOT_CONTENT = /(^|\/)(node_modules|dist|build|vendor|\.[^/]*)(\/|$)/;

export interface FolderCandidate {
  readonly name: string;
  readonly folder: string;
  readonly format: 'md' | 'mdx';
  /** Some of its entries, to be read. */
  readonly samples: readonly TreeFile[];
}

/** The folder of `src/content/` or `content/` a file is in, or else the folder it is in. */
function folderOf(path: string): string | undefined {
  const content = /^((?:src\/)?content\/[^/]+)\//.exec(path)?.[1];
  if (content) return content;
  const at = path.lastIndexOf('/');
  return at > 0 ? path.slice(0, at) : undefined;
}

export function candidates(files: readonly TreeFile[]): FolderCandidate[] {
  const folders = new Map<string, TreeFile[]>();
  for (const file of files) {
    if (!/\.mdx?$/i.test(file.path) || /(^|\/)readme\.mdx?$/i.test(file.path)) continue;
    if (NOT_CONTENT.test(file.path)) continue;
    const folder = folderOf(file.path);
    if (folder === undefined) continue;
    folders.set(folder, [...(folders.get(folder) ?? []), file]);
  }
  const taken = new Set<string>();
  return [...folders]
    .sort(([a, one], [b, two]) => two.length - one.length || a.localeCompare(b))
    .slice(0, MOST_FOLDERS)
    .map(([folder, entries]) => {
      let name = folder.slice(folder.lastIndexOf('/') + 1).replace(/[^A-Za-z0-9_-]+/g, '-');
      if (!NAME.test(name)) name = `c-${name}`.slice(0, 60);
      let unique = name;
      for (let n = 2; taken.has(unique); n++) unique = `${name}-${n}`;
      taken.add(unique);
      const mdx = entries.filter((file) => /\.mdx$/i.test(file.path)).length;
      return {
        name: unique,
        folder,
        format: mdx * 2 > entries.length ? ('mdx' as const) : ('md' as const),
        samples: entries.filter((file) => file.size <= LARGEST_ENTRY).slice(0, MOST_SAMPLES),
      };
    });
}

/** A file's YAML frontmatter, or nothing where it has none that reads as one. */
export function frontmatter(text: string): Record<string, unknown> | undefined {
  const block = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text)?.[1];
  if (block === undefined) return undefined;
  try {
    // No aliases followed far, so that a file made of them cannot grow without end.
    const value = parseYaml(block, { maxAliasCount: 20, logLevel: 'error' }) as unknown;
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}.*)?$/;

function typeOf(name: string, values: readonly unknown[]): Field | undefined {
  const all = (test: (value: unknown) => boolean) => values.every(test);
  if (all((v) => typeof v === 'boolean')) return { name, type: 'boolean' };
  if (all((v) => typeof v === 'number')) return { name, type: 'number' };
  if (all((v) => typeof v === 'string' && DATE.test(v))) {
    const time = values.some((v) => String(v).length > 10);
    return { name, type: 'date', ...(time ? { time: true } : {}) };
  }
  if (all((v) => typeof v === 'string')) {
    const long = values.some((v) => String(v).length > 120 || String(v).includes('\n'));
    return { name, type: 'text', ...(long ? { multiline: true } : {}) };
  }
  if (all((v) => Array.isArray(v))) {
    const items = (values as unknown[][]).flat();
    if (items.every((v) => typeof v === 'string')) return { name, type: 'list', of: 'text' };
    if (items.every((v) => typeof v === 'number')) return { name, type: 'list', of: 'number' };
  }
  return undefined;
}

/**
 * The fields at least half of the sampled entries have, in the order first met, each of the kind all its values are, required where every
 * entry has it. A key of mixed or deeper values is left out.
 */
export function sharedFields(entries: readonly Record<string, unknown>[]): Field[] {
  const values = new Map<string, unknown[]>();
  for (const entry of entries) {
    for (const [key, value] of Object.entries(entry)) {
      if (!NAME.test(key) || value === null || value === undefined) continue;
      values.set(key, [...(values.get(key) ?? []), value]);
    }
  }
  return [...values].flatMap(([name, seen]) => {
    if (seen.length * 2 < entries.length) return [];
    const field = typeOf(name, seen);
    if (!field) return [];
    return [seen.length === entries.length ? { ...field, required: true } : field];
  });
}
