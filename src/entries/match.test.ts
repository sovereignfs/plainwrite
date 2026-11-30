import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { globSync } from 'tinyglobby';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { entryFiles } from './match';

/** A collection's folder with the kinds of names that patterns treat differently. */
const FILES = [
  'first-post.md',
  'using-mdx.mdx',
  'Hello World.md',
  '_hidden.md',
  '_releases/v2.md',
  '_releases/deep/v1.md',
  'drafts/a.md',
  'drafts/deep/b.md',
  'guides/index.md',
  'guides/_draft.md',
  'name [1] (copy).md',
  '.dot.md',
  '.obsidian/note.md',
  '.well/top.md',
  'sub/.well/inner.md',
  'README.markdown',
  'shouting.MD',
  'page.mdoc',
  'data.json',
  'image.png',
  'md',
  'folder.md/inside.txt',
];

const sorted = (paths: readonly string[]) => [...paths].sort();

describe('which files of a folder are entries', () => {
  let disk: string;
  beforeAll(() => {
    disk = mkdtempSync(path.join(tmpdir(), 'plainwrite-glob-'));
    for (const file of FILES) {
      mkdirSync(path.dirname(path.join(disk, file)), { recursive: true });
      writeFileSync(path.join(disk, file), file);
    }
  });
  afterAll(() => rm(disk, { recursive: true, force: true }));

  const matched = (pattern: string | string[]) => sorted(entryFiles(FILES, pattern));

  it.each<[string, string | string[]]>([
    ['the default pattern', '**/*.{md,mdx}'],
    ['Starlight’s', '**/[^_]*.{markdown,mdown,mkdn,mkd,mdwn,md,mdx}'],
    ['names that begin with _ left out', ['**/*.md', '!**/_*']],
    ['a folder left out by its name', ['**/*.md', '!drafts']],
    ['a folder left out by what is in it', ['**/*.md', '!drafts/*']],
    ['a leading ./', './**/*.md'],
    ['a leading ./ on what is left out', ['./**/*.md', '!./drafts/**']],
    ['one folder', 'guides/*.md'],
    ['one folder, left out by its own name', ['drafts/**/*.md', '!drafts']],
    ['a folder under the one the pattern begins in', ['drafts/**/*.md', '!drafts/deep']],
    ['only what is left out', '!**/_*'],
    ['an extglob', '!(drafts)/*.md'],
    ['an exclusion said twice over', ['**/*.md', '!!drafts/**']],
    ['a folder beginning with a dot, named', '.obsidian/*.md'],
    ['a folder beginning with a dot, anywhere', '**/.well/*.md'],
    ['everything', '**/*'],
    ['a trailing slash', 'guides/*/'],
    ['brackets as they are', 'name \\[1\\] (copy).md'],
  ])('matches %s as tinyglobby matches a disk, of what is Markdown', (_, pattern) => {
    const onDisk = globSync(pattern, { cwd: disk, expandDirectories: false });
    expect(matched(pattern)).toEqual(sorted(onDisk.filter((file) => /\.mdx?$/.test(file))));
  });

  it('takes every .md and .mdx file but those whose name begins with a dot, and no other', () => {
    expect(matched('**/*')).toEqual(
      sorted([
        'first-post.md',
        'using-mdx.mdx',
        'Hello World.md',
        '_hidden.md',
        '_releases/v2.md',
        '_releases/deep/v1.md',
        'drafts/a.md',
        'drafts/deep/b.md',
        'guides/index.md',
        'guides/_draft.md',
        'name [1] (copy).md',
      ]),
    );
  });

  it('leaves out everything under a folder that an exclusion names, not the names alone', () => {
    expect(matched(['**/*.md', '!**/_*'])).toEqual(
      sorted([
        'first-post.md',
        'Hello World.md',
        'drafts/a.md',
        'drafts/deep/b.md',
        'guides/index.md',
        'name [1] (copy).md',
      ]),
    );
  });

  it('leaves out Starlight’s _ files and no folder, and lists no kind Astro does not read', () => {
    const listed = matched('**/[^_]*.{markdown,mdown,mkdn,mkd,mdwn,md,mdx}');
    expect(listed).toContain('_releases/v2.md');
    expect(listed).not.toContain('_hidden.md');
    expect(listed).not.toContain('guides/_draft.md');
    expect(listed).not.toContain('README.markdown');
  });

  it('walks the paths it is given and nothing of a disk', () => {
    expect(entryFiles(['only/in-the-listing.md'], '**/*.md')).toEqual(['only/in-the-listing.md']);
    expect(entryFiles([], '**/*.md')).toEqual([]);
    expect(entryFiles([], `${disk}/**/*.md`)).toEqual([]);
  });
});
