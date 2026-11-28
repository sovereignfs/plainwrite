import { describe, expect, it } from 'vitest';
import type { TreeFile } from '../provider/types';
import { candidates, frontmatter, MOST_FOLDERS, MOST_SAMPLES, sharedFields } from './folders';

const file = (path: string, size = 10): TreeFile => ({
  path,
  size,
  sha: '0'.repeat(40),
  executable: false,
});

describe('folders of Markdown', () => {
  it('takes a folder of content, or the folder a file is in, the fullest first', () => {
    const found = candidates(
      [
        'README.md',
        'about.md',
        'src/content/blog/a.md',
        'src/content/blog/2026/b.mdx',
        'src/content/blog/c.md',
        'content/notes/one.md',
        'content/notes/two.md',
        'docs/guide.mdx',
        'docs/README.md',
        'node_modules/x/readme-too.md',
        '.github/ISSUE.md',
        'dist/out.md',
        'src/pages/index.astro',
      ].map((path) => file(path)),
    );
    expect(found.map(({ name, folder, format }) => [name, folder, format])).toEqual([
      ['blog', 'src/content/blog', 'md'],
      ['notes', 'content/notes', 'md'],
      ['docs', 'docs', 'mdx'],
    ]);
  });

  it('gives each a name of its own, takes few, and reads few and small files', () => {
    const many = candidates(
      Array.from({ length: 30 }, (_, n) => file(`f${n}/posts/a.md`)).concat(
        Array.from({ length: 20 }, (_, n) => file(`f0/posts/${n}.md`, n === 0 ? 1e7 : 10)),
      ),
    );
    expect(many).toHaveLength(MOST_FOLDERS);
    expect(new Set(many.map((each) => each.name)).size).toBe(MOST_FOLDERS);
    expect(many[0]?.samples).toHaveLength(MOST_SAMPLES);
    expect(many[0]?.samples.every((each) => each.size < 1e6)).toBe(true);
  });
});

describe('frontmatter', () => {
  it('reads YAML between the dashes, after a byte order mark and with either line ending', () => {
    expect(frontmatter('\uFEFF---\r\ntitle: A\r\ntags: [x]\r\n---\r\nBody')).toEqual({
      title: 'A',
      tags: ['x'],
    });
  });

  it.each(['no frontmatter', '---\n: : :\n---\n', '---\n- a list\n---\n', '+++\ntitle = 1\n+++\n'])(
    'has nothing of %j',
    (text) => {
      expect(frontmatter(text)).toBeUndefined();
    },
  );

  it('does not grow without end from aliases', () => {
    const bomb = ['a: &a [x, x, x, x, x, x, x, x, x]'];
    for (const [name, of] of ['ba', 'cb', 'dc', 'ed', 'fe', 'gf']) {
      bomb.push(`${name}: &${name} [${Array(9).fill(`*${of}`).join(', ')}]`);
    }
    expect(frontmatter(`---\n${bomb.join('\n')}\n---\n`)).toBeUndefined();
  });
});

describe('the fields entries share', () => {
  it('are those most entries have, each of the kind all its values are, required where all have it', () => {
    expect(
      sharedFields([
        { title: 'A', date: '2026-01-02', tags: ['x'], draft: false, rank: 1, rare: 'y', mixed: 1 },
        { title: 'B', date: '2026-01-03', tags: [], draft: true, rank: 2, mixed: 'two' },
        { title: 'C', date: '2026-02-01', rank: 3, deep: { a: 1 }, 'bad key': 1, empty: null },
      ]),
    ).toEqual([
      { name: 'title', type: 'text', required: true },
      { name: 'date', type: 'date', required: true },
      { name: 'tags', type: 'list', of: 'text' },
      { name: 'draft', type: 'boolean' },
      { name: 'rank', type: 'number', required: true },
    ]);
  });

  it('tells a time from a day, and long text from short', () => {
    expect(sharedFields([{ at: '2026-01-02T10:00:00Z', about: 'x'.repeat(200) }])).toMatchObject([
      { name: 'at', type: 'date', time: true },
      { name: 'about', type: 'text', multiline: true },
    ]);
  });
});
