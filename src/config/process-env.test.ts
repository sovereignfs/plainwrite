import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SETTING_NAMES } from './env';

const ROOT = path.resolve(import.meta.dirname, '../..');

/** Every source file under a folder, as a path from the repository's root. */
function files(folder: string): string[] {
  return readdirSync(path.join(ROOT, folder)).flatMap((name) => {
    const relative = path.join(folder, name);
    if (statSync(path.join(ROOT, relative)).isDirectory()) return files(relative);
    return /\.(ts|tsx|mjs)$/.test(name) ? [relative] : [];
  });
}

const source = [
  ...files('src'),
  ...files('app'),
  ...files('lib'),
  'proxy.ts',
  'instrumentation.ts',
  'instrumentation-node.ts',
].filter((file) => !/\.test\.tsx?$/.test(file));

const text = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

describe('where the environment is read', () => {
  it('is only in src/config: nothing else touches process.env', () => {
    const offenders = source
      .filter((file) => !file.startsWith(`src${path.sep}config${path.sep}`))
      .filter((file) => {
        // The one other use: Next's own variable that says which runtime is starting.
        const rest = text(file).replaceAll('process.env.NEXT_RUNTIME', '');
        return rest.includes('process.env');
      });
    expect(offenders).toEqual([]);
  });
});

describe('.env.example', () => {
  /** The names `.env.example` gives, set or commented out. */
  const example = new Set(
    [...text('.env.example').matchAll(/^#? ?([A-Z][A-Z0-9_]+)=/gm)].map((match) => match[1] ?? ''),
  );
  // A secret may be given by its `_FILE` form alone, and the plain name is the same setting.
  const isGiven = (name: string) => example.has(name) || example.has(`${name}_FILE`);

  it('gives every setting that is declared', () => {
    expect(SETTING_NAMES.filter((name) => !isGiven(name))).toEqual([]);
    expect(SETTING_NAMES.length).toBeGreaterThan(20);
  });

  it('gives nothing of Plainwrite’s that is not declared', () => {
    const declared = new Set(SETTING_NAMES);
    const stray = [...example].filter(
      (name) => name.startsWith('PLAINWRITE_') && !declared.has(name.replace(/_FILE$/, '')),
    );
    expect(stray).toEqual([]);
  });

  it('is complete for every PLAINWRITE_ setting the code names', () => {
    const named = new Set(
      source.flatMap((file) =>
        [...text(file).matchAll(/['"`](PLAINWRITE_[A-Z0-9_]+?)(?:_FILE)?['"`]/g)].map(
          (match) => match[1] ?? '',
        ),
      ),
    );
    expect([...named].filter((name) => name !== 'PLAINWRITE_' && !isGiven(name))).toEqual([]);
    expect(named.size).toBeGreaterThan(5);
  });
});
