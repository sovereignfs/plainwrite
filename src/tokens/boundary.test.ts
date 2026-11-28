import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/** **A stored token is opened in one place** (DESIGN.md §11.2): nothing outside `src/tokens/` can reach what opens one. */
const ROOT = path.resolve(import.meta.dirname, '../..');

function files(folder: string): string[] {
  return readdirSync(path.join(ROOT, folder)).flatMap((name) => {
    const relative = path.posix.join(folder, name);
    return statSync(path.join(ROOT, relative)).isDirectory() ? files(relative) : [relative];
  });
}

const sources = [...files('app'), ...files('src')].filter(
  (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file),
);

/** The files that import a module whose path ends as given. */
const importers = (ending: RegExp) =>
  sources.filter((file) => {
    const imports = readFileSync(path.join(ROOT, file), 'utf8').matchAll(
      /(?:from|import\()\s*'([^']+)'/g,
    );
    return [...imports].some(([, from = '']) => {
      const target = from.startsWith('.')
        ? path.posix.join(path.posix.dirname(file), from)
        : from.replace(/^@\//, '');
      return ending.test(target);
    });
  });

describe('opening a stored token', () => {
  it('is imported by src/tokens/ alone', () => {
    const found = importers(/^src\/tokens\/secret$/);
    expect(found.length).toBeGreaterThan(0);
    expect(found.filter((file) => !file.startsWith('src/tokens/'))).toEqual([]);
  });

  it('is the one use made of the envelope', () => {
    const found = importers(/^src\/crypto\/envelope$/);
    expect(found.filter((file) => !/^src\/(tokens|crypto)\//.test(file))).toEqual([]);
  });
});
