import { describe, expect, it } from 'vitest';
import type { Field } from '../site/schema';
import { type EntryEdit, EntryError, readEntry, splitEntry, writeEntry } from './file';

const bytes = (text: string) => new TextEncoder().encode(text);
const textOf = (data: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(data);
const write = (source: string, edit: EntryEdit, model?: Field[]) =>
  textOf(writeEntry(bytes(source), edit, model));
const set = (source: string, fields: Record<string, unknown>, model?: Field[]) =>
  write(source, { fields }, model);
const file = (...lines: string[]) => `${lines.join('\n')}\n`;
const failure = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    if (error instanceof EntryError) return error.kind;
    throw error;
  }
  return 'nothing';
};

const BOM = '\uFEFF';

const POST = file(
  '---',
  '# Written by hand.',
  "title: 'Notes: a start'   # shown in lists",
  'description: "Why we began"',
  'pubDate:   2022-07-08',
  '',
  'tags:',
  '  - astro',
  '  # kept for the archive',
  '  - "web"      # the old name',
  'hero:',
  '  image: ./cover.jpg',
  '  alt: A hill',
  'order: 3',
  'draft: false',
  'unknown_key: [1,2 , 3]',
  '---',
  '',
  'First paragraph.',
  '',
  '---',
  '',
  'Last paragraph.',
);

describe('splitting a file', () => {
  it.each([
    ['frontmatter and body', '---\na: 1\n---\nBody\n', 'a: 1\n', 'Body\n'],
    ['a closing line that ends the file', '---\na: 1\n---', 'a: 1\n', ''],
    ['empty frontmatter', '---\n---\nBody', '', 'Body'],
    ['spaces after the dashes', '--- \na: 1\n---\t\nBody', 'a: 1\n', 'Body'],
    ['empty lines before the first dashes', '\n\n---\na: 1\n---\nBody', 'a: 1\n', 'Body'],
    ['a byte order mark and CRLF', `${BOM}---\r\na: 1\r\n---\r\nBody\r\n`, 'a: 1\r\n', 'Body\r\n'],
    ['a rule in the body', '---\na: 1\n---\nx\n\n---\ny\n', 'a: 1\n', 'x\n\n---\ny\n'],
    ['words after the first dashes', '--- # c\na: 1\n---\nB', ' # c\na: 1\n', 'B'],
    ['words after the closing dashes', '---\na: 1\n---B\n', 'a: 1\n', 'B\n'],
    ['a longer line of dashes that closes', '---\na: 1\n----\nB', 'a: 1\n', '-\nB'],
    ['TOML', '+++\na = 1\n+++\nB', 'a = 1\n', 'B'],
    ['no frontmatter', '# Title\n\n---\n', '', '# Title\n\n---\n'],
    ['dashes never closed', '---\na: 1\n', '', '---\na: 1\n'],
    ['dashes after text', 'x\n---\na: 1\n---\n', '', 'x\n---\na: 1\n---\n'],
    ['an empty file', '', '', ''],
  ])('finds the parts of %s, which put together are the file', (_, source, frontmatter, body) => {
    const parts = splitEntry(source);
    expect([parts.frontmatter, parts.body]).toEqual([frontmatter, body]);
    expect(parts.bom + parts.open + parts.frontmatter + parts.close + parts.body).toBe(source);
  });
});

/** Astro's own expression for what a file's frontmatter is (MIT; `packages/internal-helpers/src/frontmatter.ts`, 2026-11-27). */
const ASTRO = /(?:^\uFEFF?|^\s*\n)(?:---|\+\+\+)([\s\S]*?\n)(?:---|\+\+\+)/;

describe('where frontmatter is', () => {
  const openings = ['', '\uFEFF', '\n', '  \n\n', '\uFEFF\n', ' ', 'x\n', '\uFEFF '];
  const firsts = ['---', '---\n', '--- \r\n', '--- # c\n', '----\n', '+++\n', '--\n'];
  const middles = ['', 'a: 1\n', 'a: 1\r\n', 'a: |\n  ---\n', 'a: 1', '\n'];
  const lasts = ['', '---', '---\n', '---  \nB', '---B', '----\n', '+++\nB', ' ---\n', '--\n'];

  it('is where Astro finds it', () => {
    let found = 0;
    for (const a of openings) {
      for (const b of firsts) {
        for (const c of middles) {
          for (const d of lasts) {
            const source = a + b + c + d;
            const parts = splitEntry(source);
            const raw = parts.close
              ? parts.open.slice(parts.open.search(/---|\+\+\+/) + 3) + parts.frontmatter
              : undefined;
            expect(raw, JSON.stringify(source)).toBe(ASTRO.exec(source)?.[1]);
            expect(parts.bom + parts.open + parts.frontmatter + parts.close + parts.body).toBe(
              source,
            );
            expect(textOf(writeEntry(bytes(source), {}))).toBe(source);
            if (raw !== undefined) found++;
          }
        }
      }
    }
    expect(found).toBeGreaterThan(500);
  });

  it('keeps what follows the dashes on their lines when a field changes', () => {
    expect(set('--- # c\na: 1\n---B\n', { a: 2 })).toBe('--- # c\na: 2\n---B\n');
    expect(set('--- # c\n---\n', { a: 2 })).toBe('--- # c\na: 2\n---\n');
  });

  it('quotes a key that would close it', () => {
    const written = set('---\na: 1\n---\n', { '---b': 2 });
    expect(written).toBe('---\na: 1\n"---b": 2\n---\n');
  });
});

describe('reading', () => {
  it('gives the fields, dates as written, and the body exactly', () => {
    expect(readEntry(bytes(POST))).toEqual({
      fields: {
        title: 'Notes: a start',
        description: 'Why we began',
        pubDate: '2022-07-08',
        tags: ['astro', 'web'],
        hero: { image: './cover.jpg', alt: 'A hill' },
        order: 3,
        draft: false,
        unknown_key: [1, 2, 3],
      },
      body: '\nFirst paragraph.\n\n---\n\nLast paragraph.\n',
    });
  });

  it('has no fields where there is no frontmatter, or an empty one', () => {
    expect(readEntry(bytes('Body\n'))).toEqual({ fields: {}, body: 'Body\n' });
    expect(readEntry(bytes('---\n# nothing yet\n---\n'))).toEqual({ fields: {}, body: '' });
  });

  it.each([
    ['toml', '+++\ntitle = "A"\n+++\nBody'],
    ['yaml', '---\na: : :\n---\nBody'],
    ['yaml', '---\na: 1\na: 2\n---\nBody'],
    ['not_a_mapping', '---\n- one\n---\nBody'],
    ['not_a_mapping', '---\njust words\n---\nBody'],
    ['too_large', `---\na: "${'x'.repeat(70_000)}"\n---\nBody`],
    ['yaml', '---\na: &a [*a]\n---\nBody'],
    ['yaml', '---\na: &a {b: *a, c: *a}\n---\nBody'],
    ['yaml', `---\na: ${'['.repeat(40)}${']'.repeat(40)}\n---\nBody`],
    [
      'yaml',
      file(
        '---',
        'a: &a [x, x, x, x, x, x, x, x, x]',
        'b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a]',
        'c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b]',
        'd: [*c, *c, *c, *c, *c, *c, *c, *c, *c]',
        '---',
        'Body',
      ),
    ],
  ])('says %s of frontmatter it cannot read, and still gives the body', (problem, source) => {
    const entry = readEntry(bytes(source));
    expect(entry.fields).toBeUndefined();
    expect(entry.problem).toBe(problem);
    expect(entry.body.trim()).toBe('Body');
    expect(textOf(writeEntry(bytes(source), {}))).toBe(source);
    expect(failure(() => set(source, { a: 1 }))).toBe('frontmatter');
    expect(write(source, { body: 'Other' })).toBe(
      source.slice(0, source.length - entry.body.length) +
        (entry.body.endsWith('\n') ? 'Other\n' : 'Other'),
    );
  });

  it('refuses bytes that are not UTF-8, rather than change them', () => {
    const latin = Uint8Array.from([0x2d, 0x2d, 0x2d, 0x0a, 0xe9, 0x0a]);
    expect(failure(() => readEntry(latin))).toBe('encoding');
    expect(failure(() => writeEntry(latin, {}))).toBe('encoding');
  });

  it('takes a tag that would run code elsewhere as nothing but text', () => {
    const source = '---\na: !!js/function "() => { throw 1 }"\n---\n';
    expect(readEntry(bytes(source)).fields).toEqual({ a: '() => { throw 1 }' });
  });
});

const UNTOUCHED: [string, string][] = [
  ['a post', POST],
  ['a post with CRLF', POST.replaceAll('\n', '\r\n')],
  ['a post with a byte order mark', BOM + POST],
  ['a post with no final newline', POST.slice(0, -1)],
  ['mixed line breaks', '---\r\ntitle: A\n---\r\none\ntwo\r\nthree\n'],
  [
    'every style of text',
    file(
      '---',
      'a: |',
      '  one',
      '   two',
      '',
      'b: >- # folded',
      '  three',
      '  four',
      'c: "five\\tsix"',
      'd: seven',
      '  eight',
      "e: 'it''s'",
      'f:',
      'g: ~',
      'h: {x: 1,  y: [ ]}',
      'i:',
      '- - 1',
      '  - 2',
      '- k: v',
      '  l: &m 3',
      'n: *m',
      'o: !!str 4',
      'p: 0x1F',
      'q: 1.50',
      '"r s": True',
      '---',
    ),
  ],
  ['an MDX entry', file('---', 'title: A', '---', "import A from './A.astro';", '', '<A b={1} />')],
  ['no frontmatter', '# Title\n\ntext'],
  ['an empty file', ''],
  ['a byte order mark alone', BOM],
];

describe('a file nothing is edited in', () => {
  it.each(UNTOUCHED)('is written back byte for byte: %s', (_, source) => {
    const data = bytes(source);
    expect(textOf(writeEntry(data, {}))).toBe(source);
    const entry = readEntry(data);
    expect(textOf(writeEntry(data, { fields: entry.fields ?? {}, body: entry.body }))).toBe(source);
  });
});

describe('editing a field', () => {
  const line = (before: string, after: string) => POST.replace(before, after);

  it('changes that line only, keeping its quoting, spacing and comment', () => {
    expect(set(POST, { title: "It's: new" })).toBe(
      line("title: 'Notes: a start'   # shown in lists", "title: 'It''s: new'   # shown in lists"),
    );
    expect(set(POST, { description: 'Say "hi"' })).toBe(line('"Why we began"', '"Say \\"hi\\""'));
    expect(set(POST, { order: 12 })).toBe(line('order: 3', 'order: 12'));
    expect(set(POST, { draft: true })).toBe(line('draft: false', 'draft: true'));
    expect(set(POST, { order: null })).toBe(line('order: 3', 'order: null'));
  });

  it.each([
    'true',
    'null',
    '12',
    '1.5',
    '2022-07-08',
    '2022-07-08 10:00:00',
    'yes',
    'off',
    '1:30',
    '~',
    'a: b',
    'a #b',
    '#a',
    '- a',
    '[a]',
    '{a}',
    '*a',
    '&a',
    '!a',
    '%a',
    '@a',
    '`a',
    '"a"',
    "'a'",
    '|',
    '>',
    ' a',
    'a ',
    '',
    'a:',
    '---',
    '...',
    'a\tb',
    'a\u0000b\u007fc\u0085d',
    'café ☕ 𝄞',
    'back\\slash',
  ])('writes the text %j so that it is read as that text', (value) => {
    const written = set('---\nplain: x\n---\n', { plain: value });
    expect(readEntry(bytes(written)).fields).toEqual({ plain: value });
    expect(written.split('\n')).toHaveLength(4);
  });

  it('writes bare what is plainly a text', () => {
    expect(set('---\na: x\n---\n', { a: 'Two words, and more' })).toBe(
      '---\na: Two words, and more\n---\n',
    );
  });

  it('removes a field with its lines, and keeps the comment above it', () => {
    expect(set(POST, { pubDate: undefined })).toBe(line('pubDate:   2022-07-08\n', ''));
    expect(set(POST, { hero: undefined })).toBe(
      line('hero:\n  image: ./cover.jpg\n  alt: A hill\n', ''),
    );
    expect(set(POST, { title: undefined })).toBe(
      line("title: 'Notes: a start'   # shown in lists\n", ''),
    );
  });

  it('puts a new field after the last', () => {
    expect(set(POST, { featured: true, series: ['a b', 'c'] })).toBe(
      line(
        'unknown_key: [1,2 , 3]\n',
        'unknown_key: [1,2 , 3]\nfeatured: true\nseries:\n  - a b\n  - c\n',
      ),
    );
  });

  it('writes a new list the way the file writes its lists', () => {
    expect(set('---\ntags:\n- a\n---\n', { more: ['b'] })).toBe(
      '---\ntags:\n- a\nmore:\n- b\n---\n',
    );
    expect(set('---\ntags: [a]\n---\n', { more: ['b', 'c'] })).toBe(
      '---\ntags: [a]\nmore: [b, c]\n---\n',
    );
  });

  it('sets a field that has no value, and one in empty or missing frontmatter', () => {
    expect(set('---\na:\nb: 1\n---\n', { a: 'x' })).toBe('---\na: x\nb: 1\n---\n');
    expect(set('---\na: # soon\nb: 1\n---\n', { a: 'x' })).toBe('---\na: x # soon\nb: 1\n---\n');
    expect(set('---\na:\nb: 1\n---\n', { a: ['x'] })).toBe('---\na:\n  - x\nb: 1\n---\n');
    expect(set('---\n---\nBody\n', { a: 'x' })).toBe('---\na: x\n---\nBody\n');
    expect(set('---\n# top\n---\n', { a: 'x' })).toBe('---\n# top\na: x\n---\n');
    expect(set('Body\n', { a: 'x' })).toBe('---\na: x\n---\nBody\n');
    expect(set('Body\r\n', { a: 'x' })).toBe('---\r\na: x\r\n---\r\nBody\r\n');
    expect(set(`${BOM}Body`, { a: 'x' })).toBe(`${BOM}---\na: x\n---\nBody`);
  });

  it('leaves a file without frontmatter alone when there is nothing to remove', () => {
    expect(set('Body\n', { a: undefined })).toBe('Body\n');
  });

  it('changes one line of a group', () => {
    const hero = { image: './cover.jpg', alt: 'A valley' };
    expect(set(POST, { hero })).toBe(line('alt: A hill', 'alt: A valley'));
    expect(set(POST, { hero: { ...hero, alt: 'A hill', credit: 'R' } })).toBe(
      line('  alt: A hill\n', '  alt: A hill\n  credit: R\n'),
    );
    expect(set(POST, { hero: { alt: 'A hill' } })).toBe(line('  image: ./cover.jpg\n', ''));
    expect(set(POST, { hero: {} })).toBe(
      line('hero:\n  image: ./cover.jpg\n  alt: A hill\n', 'hero: {}\n'),
    );
  });

  it('takes a group’s keys in another order for the same group', () => {
    expect(set(POST, { hero: { alt: 'A hill', image: './cover.jpg' } })).toBe(POST);
  });

  describe('of a list', () => {
    const tags = (...items: string[]) =>
      line('  - astro\n  # kept for the archive\n  - "web"      # the old name\n', file(...items));

    it('changes one item’s line, keeping its quoting and comment', () => {
      expect(set(POST, { tags: ['astro', 'net'] })).toBe(
        tags('  - astro', '  # kept for the archive', '  - "net"      # the old name'),
      );
    });

    it('adds a line for a new item, quoted as the others are', () => {
      expect(set(POST, { tags: ['astro', 'web', 'new'] })).toBe(
        tags('  - astro', '  # kept for the archive', '  - "web"      # the old name', '  - "new"'),
      );
      expect(set(POST, { tags: ['new', 'astro', 'web'] })).toBe(
        tags('  - "new"', '  - astro', '  # kept for the archive', '  - "web"      # the old name'),
      );
    });

    it('removes a removed item’s line, and no comment of its own line', () => {
      expect(set(POST, { tags: ['web'] })).toBe(
        tags('  # kept for the archive', '  - "web"      # the old name'),
      );
      expect(set(POST, { tags: ['astro'] })).toBe(tags('  - astro', '  # kept for the archive'));
    });

    it('moves an item with its line', () => {
      expect(set(POST, { tags: ['web', 'astro'] })).toBe(
        tags('  # kept for the archive', '  - "web"      # the old name', '  - astro'),
      );
      expect(set('---\nl:\n- a # 1\n- b # 2\n- c # 3\n---\n', { l: ['c', 'a', 'b'] })).toBe(
        '---\nl:\n- c # 3\n- a # 1\n- b # 2\n---\n',
      );
    });

    it('writes an emptied list in brackets, keeping the comments that stood in it', () => {
      expect(set(POST, { tags: [] })).toBe(
        line(
          'tags:\n  - astro\n  # kept for the archive\n  - "web"      # the old name\n',
          'tags: []      # the old name\n  # kept for the archive\n',
        ),
      );
    });

    it('edits one key of one item of a list of groups', () => {
      const source = file(
        '---',
        'features:',
        '  - title: "One"',
        '    points: [a, b]',
        '',
        '  - title: "Two"',
        '    points: [c]',
        '---',
      );
      expect(
        set(source, {
          features: [
            { title: 'One', points: ['a', 'b'] },
            { title: 'Second', points: ['c'] },
          ],
        }),
      ).toBe(source.replace('"Two"', '"Second"'));
      expect(set(source, { features: [{ title: 'Two', points: ['c'] }] })).toBe(
        file('---', 'features:', '', '  - title: "Two"', '    points: [c]', '---'),
      );
    });

    it('keeps brackets, their spacing and the quoting inside them', () => {
      const source = '---\ntags: [ "a", "b" ]\n---\n';
      expect(set(source, { tags: ['a', 'c'] })).toBe('---\ntags: [ "a", "c" ]\n---\n');
      expect(set(source, { tags: ['a', 'b', 'c'] })).toBe('---\ntags: [ "a", "b", "c" ]\n---\n');
      expect(set(source, { tags: ['b'] })).toBe('---\ntags: [ "b" ]\n---\n');
      expect(set(source, { tags: [] })).toBe('---\ntags: []\n---\n');
      expect(set('---\ntags: []\n---\n', { tags: ['a', 'b, c'] })).toBe(
        '---\ntags: [a, "b, c"]\n---\n',
      );
    });

    it('keeps a list in brackets on its own lines', () => {
      const source = '---\ntags:\n  [\n    "a",\n    "b",\n  ]\nz: 1\n---\n';
      expect(set(source, { tags: ['a', 'b', 'c'] })).toBe(
        '---\ntags:\n  [\n    "a",\n    "b",\n    "c",\n  ]\nz: 1\n---\n',
      );
    });

    it('refuses to rewrite brackets with a comment inside, rather than lose it', () => {
      const source = '---\ntags: [\n  a, # first\n  b\n]\n---\n';
      expect(set(source, { tags: ['a', 'c'] })).toBe(source.replace('  b\n', '  c\n'));
      expect(failure(() => set(source, { tags: ['a'] }))).toBe('unwritable');
    });
  });

  it('writes a very long list again, whole, and quickly', () => {
    const items = Array.from({ length: 5000 }, (_, n) => `a${n}`);
    for (const source of [
      `---\nl:\n${items.map((item) => `  - ${item}\n`).join('')}z: 1\n---\n`,
      `---\nl: [${items.join(', ')}]\nz: 1\n---\n`,
    ]) {
      const written = set(source, { l: [...items].reverse().slice(1) });
      expect(readEntry(bytes(written)).fields).toEqual({ l: [...items].reverse().slice(1), z: 1 });
    }
  });

  it('edits mappings in braces', () => {
    const source = '---\nm: {a: 1, b: two}\n---\n';
    expect(set(source, { m: { a: 2, b: 'two' } })).toBe('---\nm: {a: 2, b: two}\n---\n');
    expect(set(source, { m: { b: 'two', c: 'x}' } })).toBe('---\nm: {b: two, c: "x}"}\n---\n');
  });

  it('edits frontmatter that is wholly in braces', () => {
    expect(set('---\n{a: 1}\n---\n', { a: 2, b: 3 })).toBe('---\n{a: 2, b: 3}\n---\n');
  });

  it('puts one shape of value in place of another', () => {
    expect(set('---\na: one # c\nb: 1\n---\n', { a: ['two'] })).toBe(
      '---\na: # c\n  - two\nb: 1\n---\n',
    );
    expect(set('---\na:\n  - one\nb: 1\n---\n', { a: 'two' })).toBe('---\na: two\nb: 1\n---\n');
    expect(set('---\na:\n  x: 1\nb: 1\n---\n', { a: null })).toBe('---\na: null\nb: 1\n---\n');
  });

  it('writes several lines as a block, and keeps a block a block', () => {
    expect(set('---\na: x # c\nb: 1\n---\n', { a: 'one\ntwo' })).toBe(
      '---\na: |- # c\n  one\n  two\nb: 1\n---\n',
    );
    const block = '---\ng:\n  a: | # c\n    one\n    two\n\nb: 1\n---\n';
    expect(set(block, { g: { a: 'one\nthree\n' } })).toBe(block.replace('    two', '    three'));
    const folded = '---\na: >-\n  one\n  two\nb: 1\n---\n';
    expect(set(folded, { a: 'three' })).toBe('---\na: >-\n  three\nb: 1\n---\n');
  });

  it.each([
    'one\ntwo\n',
    'one\ntwo\n\n\n',
    '  indented\nnot\n',
    '\nafter an empty line',
    '\n',
    'a \nb',
  ])('reads %j back from wherever it is written', (value) => {
    for (const source of [
      '---\na: x\nz: 1\n---\n',
      '---\na: |\n  old\nz: 1\n---\n',
      '---\na: "x"\nz: 1\n---\n',
      '---\nl:\n- x\nz: 1\n---\n',
    ]) {
      const target = source.includes('l:') ? { l: [value] } : { a: value };
      const written = set(source, target);
      expect(readEntry(bytes(written)).fields).toMatchObject({ ...target, z: 1 });
    }
  });

  it('reads a text’s line breaks as YAML does', () => {
    expect(set('---\na: "x"\n---\n', { a: 'one\r\ntwo' })).toBe('---\na: "one\\ntwo"\n---\n');
  });

  it('keeps CRLF, a byte order mark and a missing final newline', () => {
    const source = `${BOM}---\r\ntitle: A\r\ntags:\r\n  - a\r\n---\r\nBody`;
    expect(set(source, { title: 'B', tags: ['a', 'b'], note: 'one\ntwo' })).toBe(
      `${BOM}---\r\ntitle: B\r\ntags:\r\n  - a\r\n  - b\r\nnote: |-\r\n  one\r\n  two\r\n---\r\nBody`,
    );
  });

  it('replaces a list that ends in a key with nothing after its colon', () => {
    expect(set('---\na:\n  - k:\nb: 1\n---\n', { a: [] })).toBe('---\na: []\nb: 1\n---\n');
    expect(set('---\na:\n  x:\nb: 1\n---\n', { a: 'x' })).toBe('---\na: x\nb: 1\n---\n');
    expect(set('---\na:\n  -\nb: 1\n---\n', { a: 'x' })).toBe('---\na: x\nb: 1\n---\n');
  });

  it('removes what follows a block that keeps its empty lines, without giving the block more', () => {
    const source = '---\na: |+\n  one\n\nb: 2\n\nc: 3\n---\n';
    expect(set(source, { b: undefined })).toBe('---\na: |+\n  one\n\nc: 3\n---\n');
    const list = '---\nl:\n- |+\n  one\n- two\n\n- three\n---\n';
    expect(set(list, { l: ['one\n', 'three'] })).toBe('---\nl:\n- |+\n  one\n- three\n---\n');
  });

  it('replaces an alias with what is given', () => {
    expect(set('---\na: &x 1\nb: *x\n---\n', { b: 2 })).toBe('---\na: &x 1\nb: 2\n---\n');
  });

  it.each([
    ['a value another field repeats', '---\na: &x 1\nb: *x\n---\n', { a: 2 }],
    ['a value another field points to', '---\na: &x 1\nb: *x\n---\n', { a: undefined }],
  ])('refuses to change %s', (_, source, fields) => {
    expect(failure(() => set(source, fields))).toBe('unwritable');
  });

  it.each([
    ['an object of a class', { a: new Date() }],
    ['a function', { a: () => 1 }],
    ['a hole in a list', { a: ['x', undefined] }],
    ['half a character', { a: '\ud800' }],
    ['half a character in a name', { '\ud800': 1 }],
  ])('refuses %s', (_, fields) => {
    expect(failure(() => set('---\nz: 1\n---\n', fields))).toBe('value');
  });

  it('takes a name that every object has for any other name', () => {
    const written = set('---\nz: 1\n---\n', { constructor: 'a', g: { toString: 'b' } });
    expect(written).toBe('---\nz: 1\nconstructor: a\ng:\n  toString: b\n---\n');
  });

  it('says nothing of the file in an error', () => {
    try {
      set('---\nsecret: : :\n---\n', { secret: 'hidden words' });
    } catch (error) {
      expect(String(error)).not.toMatch(/secret|hidden words/);
      return;
    }
    expect.unreachable();
  });
});

describe('editing a date', () => {
  const model: Field[] = [
    { name: 'day', type: 'date' },
    { name: 'at', type: 'date', time: true },
    { name: 'was', type: 'date' },
    { name: 'group', type: 'object', fields: [{ name: 'day', type: 'date' }] },
  ];
  const source = file(
    '---',
    'day: 2022-07-08',
    'at: "2022-07-08T10:00:00+05:30" # quoted',
    'was: Jul 08 2022',
    'group:',
    '  day: 2022-07-08T00:00:00Z',
    '---',
  );

  it('writes it in the form the file used', () => {
    const written = set(
      source,
      { day: '2023-01-02', at: '2023-01-02T11:15', group: { day: '2023-01-02' } },
      model,
    );
    expect(written).toBe(
      source
        .replace('day: 2022-07-08\n', 'day: 2023-01-02\n')
        .replace('"2022-07-08T10:00:00+05:30"', '"2023-01-02T11:15:00+05:30"')
        .replace('day: 2022-07-08T00:00:00Z', 'day: 2023-01-02T00:00:00Z'),
    );
  });

  it('writes ISO in place of a date in words, and keeps it a text, as the site’s schema may ask', () => {
    expect(set(source, { was: '2023-01-02' }, model)).toBe(
      source.replace('Jul 08 2022', '"2023-01-02"'),
    );
  });

  it('keeps what the build reads as a text a text, and what it reads as a date a date', () => {
    // Without seconds, a date and time written bare is a text to Astro, and stays one.
    const short = '---\nat: 2022-07-08T10:00\n---\n';
    expect(set(short, { at: '2023-01-02T11:15:30' }, model)).toBe(
      '---\nat: "2023-01-02T11:15:30"\n---\n',
    );
    // A date where nothing, or no text, stood.
    expect(set('---\nday: ~\n---\n', { day: '2023-01-02' }, model)).toBe(
      '---\nday: 2023-01-02\n---\n',
    );
    const braces = '---\ngroup: {day: "2022-07-08", other: 1}\n---\n';
    expect(set(braces, { group: { day: '2023-01-02' } }, model)).toBe(
      '---\ngroup: {day: "2023-01-02"}\n---\n',
    );
  });

  it('writes a new one in the collection’s form', () => {
    expect(set('---\n---\n', { day: '2023-01-02', at: '2023-01-02T11:15' }, model)).toBe(
      '---\nday: 2023-01-02\nat: 2023-01-02T11:15:00\n---\n',
    );
  });

  it('keeps a bare date bare where no field says it is one', () => {
    expect(set(source, { day: '2023-01-02' })).toBe(
      source.replace('day: 2022-07-08\n', 'day: 2023-01-02\n'),
    );
  });

  it('changes nothing when the date says the same', () => {
    expect(
      set(source, { day: '2022-07-08', at: '2022-07-08T10:00', was: 'Jul 08 2022' }, model),
    ).toBe(source);
  });

  it('refuses a date that is not ISO', () => {
    expect(failure(() => set(source, { day: '2 January 2023' }, model))).toBe('date');
    expect(failure(() => set(source, { day: '' }, model))).toBe('date');
  });
});

describe('editing the body', () => {
  const source = '---\ntitle: A   # c\n---\n\none\ntwo\n';

  it('leaves the frontmatter’s bytes alone', () => {
    expect(write(source, { body: '\none\nthree\n' })).toBe(
      '---\ntitle: A   # c\n---\n\none\nthree\n',
    );
  });

  it('gives it the file’s line breaks', () => {
    const crlf = source.replaceAll('\n', '\r\n');
    expect(write(crlf, { body: '\none\nthree\nfour\n' })).toBe(
      '---\r\ntitle: A   # c\r\n---\r\n\r\none\r\nthree\r\nfour\r\n',
    );
    expect(write(source, { body: '\r\none\r\nthree\r\n' })).toBe(
      '---\ntitle: A   # c\n---\n\none\nthree\n',
    );
  });

  it('is not edited where only the line breaks differ', () => {
    const mixed = '---\n---\none\r\ntwo\nthree\r\n';
    expect(write(mixed, { body: 'one\ntwo\nthree\n' })).toBe(mixed);
  });

  it('keeps each unchanged line’s own break in a file that mixes them', () => {
    const mixed = '---\n---\none\r\ntwo\r\nthree\nfour\r\n';
    expect(write(mixed, { body: 'one\ntwo\nTHREE\nfour\n' })).toBe(
      '---\n---\none\r\ntwo\r\nTHREE\r\nfour\r\n',
    );
    expect(write('---\n---\none\r\ntwo\nthree\r\n', { body: 'ONE\ntwo\nthree\n' })).toBe(
      '---\n---\nONE\r\ntwo\nthree\r\n',
    );
  });

  it('ends the file as it ended', () => {
    expect(write(source, { body: '\nnew' })).toBe('---\ntitle: A   # c\n---\n\nnew\n');
    expect(write(source.slice(0, -1), { body: '\nnew\n\n' })).toBe(
      '---\ntitle: A   # c\n---\n\nnew',
    );
    expect(write(source.slice(0, -1), { body: '\none\ntwo\n' })).toBe(source.slice(0, -1));
    expect(write('one\r\n', { body: 'two' })).toBe('two\r\n');
  });

  it('starts a body on its own line after frontmatter that ended the file', () => {
    expect(write('---\na: 1\n---', { body: 'new' })).toBe('---\na: 1\n---\nnew');
    expect(write('---\r\na: 1\r\n---', { body: 'new\n' })).toBe('---\r\na: 1\r\n---\r\nnew');
  });

  it('can be emptied, or written into an empty file', () => {
    expect(write(source, { body: '' })).toBe('---\ntitle: A   # c\n---\n');
    expect(write('', { body: 'new\n' })).toBe('new\n');
  });

  it('keeps a byte order mark', () => {
    expect(write(`${BOM}one\n`, { body: 'two\n' })).toBe(`${BOM}two\n`);
  });

  it('is refused where it would become frontmatter, or holds half a character', () => {
    expect(failure(() => write('Body\n', { body: '---\na: 1\n---\n' }))).toBe('unwritable');
    expect(failure(() => write('Body\n', { body: '\udc00' }))).toBe('value');
  });

  it('is edited together with the fields', () => {
    expect(write(source, { fields: { title: 'B' }, body: '\nnew\n' })).toBe(
      '---\ntitle: B   # c\n---\n\nnew\n',
    );
  });
});
