import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACCESS } from './routes';

const ROOT = path.resolve(import.meta.dirname, '../..');

/** Every file under a folder, as a path from the repository's root. */
function files(folder: string): string[] {
  return readdirSync(path.join(ROOT, folder)).flatMap((name) => {
    const relative = path.posix.join(folder, name);
    return statSync(path.join(ROOT, relative)).isDirectory() ? files(relative) : [relative];
  });
}

/** The address Next serves a file of `app/` at: a route group, `(app)`, and a slot, `@modal`, are not part of it. */
const addressOf = (file: string) =>
  `/${file
    .split('/')
    .slice(1, -1)
    .filter((part) => !/^\(.*\)$/.test(part) && !part.startsWith('@'))
    .join('/')}`;

const app = files('app');
const pages = app.filter((file) => /\/page\.tsx?$/.test(file)).map(addressOf);
const routes = [
  ...app.filter((file) => /\/route\.tsx?$/.test(file)).map(addressOf),
  // Next's metadata files that are served at an address of their own.
  ...(app.includes('app/manifest.ts') ? ['/manifest.webmanifest'] : []),
];

/** Every function a `'use server'` file exports: each is a public endpoint. */
const actions = [...app, ...files('src')]
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
  .flatMap((file) => {
    const source = readFileSync(path.join(ROOT, file), 'utf8');
    if (!/^\s*(['"])use server\1/.test(source)) return [];
    return [...source.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(
      (match) => `${file}#${match[1]}`,
    );
  });

const listed = (kind: 'page' | 'route' | 'action') =>
  ACCESS.filter((a) => a.kind === kind)
    .map((a) => a.address)
    .sort();

describe('the list of who may use what', () => {
  it('names every page in app/, and no page that is not there', () => {
    expect(listed('page')).toEqual([...pages].sort());
  });

  it('names every route in app/, and no route that is not there', () => {
    expect(listed('route')).toEqual([...routes].sort());
  });

  it('names every server action, and no action that is not there', () => {
    expect(listed('action')).toEqual([...actions].sort());
  });

  it('says who for each, once', () => {
    const keys = ACCESS.map((a) => `${a.kind} ${a.address}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const entry of ACCESS) expect(entry.note.length, entry.address).toBeGreaterThan(10);
  });

  it('allows a server action nowhere but in a file of its own', () => {
    // An action marked inside another file would not be seen above, so there are none.
    const inline = [...app, ...files('src')]
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .filter((file) =>
        /^\s+(['"])use server\1/m.test(readFileSync(path.join(ROOT, file), 'utf8')),
      );
    expect(inline).toEqual([]);
  });
});
