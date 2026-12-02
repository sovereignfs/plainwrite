import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isMap, isScalar, parse, parseDocument } from 'yaml';
import type { Field } from '../site/schema';
import { readEntry, splitEntry, writeEntry } from './file';
import { isRecord } from './values';

/**
 * **The round trip over real entries** (DESIGN.md §5.3, §7.2): every entry of the corpus (`src/testing/corpus/`) is written back byte for
 * byte unedited, and a field's edit changes only that field's lines. What may change is worked out here from the file itself, never from
 * the code under test.
 */
const CORPUS = fileURLToPath(new URL('../testing/corpus/', import.meta.url));
const ENTRIES = 89;

interface Listed {
  path: string;
  sha: string;
  size: number;
}
interface Source {
  repository: string;
  commit: string;
  folder: string;
  licence: string;
  licenceFile: Listed;
  entries: Listed[];
}

const sources = JSON.parse(readFileSync(join(CORPUS, 'sources.json'), 'utf8')) as Source[];
const named = (source: Source, file: Listed) => ({
  ...file,
  name: `${source.folder}/${file.path}`,
});
const entries = sources.flatMap((source) => source.entries.map((file) => named(source, file)));
const listed = [...entries, ...sources.map((source) => named(source, source.licenceFile))];
const bytesOf = (name: string) => readFileSync(join(CORPUS, 'files', name));

const decode = (data: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(data);
const encode = (text: string) => Buffer.from(text, 'utf8');

/** The forms a real entry may also come in, which public repositories hold few of. */
const VARIANTS: [string, (text: string) => string][] = [
  ['as it is', (text) => text],
  ['with CRLF', (text) => text.replace(/\r?\n/g, '\r\n')],
  ['with a byte order mark', (text) => `\uFEFF${text}`],
  ['without a final newline', (text) => text.replace(/(\r?\n)+$/, '')],
  ['with a final newline', (text) => text.replace(/(\r?\n)?$/, '\n')],
  ['with CRLF and a byte order mark', (text) => `\uFEFF${text.replace(/\r?\n/g, '\r\n')}`],
  ['with spaces after the dashes', (text) => text.replace(/^---(?=\r?$)/gm, '--- \t')],
];

const ISO = /^\d{4}-\d{2}-\d{2}/;
const WORDS_DATE = /^(\d{1,2} [A-Z][a-z]+|[A-Z][a-z]{2,8} \d{1,2},?) \d{4}$/;
const isDate = (value: unknown): value is string =>
  typeof value === 'string' && (WORDS_DATE.test(value) || /^\d{4}-\d{2}-\d{2}([T ]|$)/.test(value));

/** The kind of each top-level value as Astro reads it (`@astrojs/internal-helpers`, `yaml.ts`, 2026-11-27): a date, a text, a list. */
function astroKinds(text: string): Record<string, string> {
  const read = parse(splitEntry(text).frontmatter, {
    schema: 'core',
    customTags: ['timestamp'],
    merge: true,
  }) as Record<string, unknown> | null;
  return Object.fromEntries(
    Object.entries(read ?? {}).map(([key, value]) => {
      if (value instanceof Date) return [key, 'date'];
      if (Array.isArray(value)) return [key, 'list'];
      return [key, value === null ? 'null' : typeof value];
    }),
  );
}

/** A collection's fields as far as its dates go, which is all that writing asks of them. */
function modelOf(values: Record<string, unknown>): Field[] {
  return Object.entries(values).flatMap(([name, value]): Field[] => {
    if (isDate(value)) return [{ name, type: 'date', time: ISO.test(value) && value.length > 10 }];
    if (isRecord(value)) return [{ name, type: 'object', fields: modelOf(value) }];
    return [];
  });
}

const fieldsOf = (data: Uint8Array) => {
  const { fields, problem } = readEntry(data);
  expect(problem).toBeUndefined();
  return fields as Record<string, unknown>;
};

/** The lines of a file that are each top-level key's own: from the key's to the last before the next that is not empty or a comment. */
function spansOf(text: string): Map<string, { from: number; to: number }> {
  const { open, bom, frontmatter } = splitEntry(text);
  const lineAt = (offset: number) => text.slice(0, offset).split('\n').length - 1;
  const base = bom.length + open.length;
  const { contents } = parseDocument(frontmatter);
  const out = new Map<string, { from: number; to: number }>();
  if (!isMap(contents)) return out;
  const lines = text.split('\n');
  contents.items.forEach((pair, at) => {
    const { key } = pair;
    if (!isScalar(key) || !key.range) throw new Error('a key with no place');
    const next = contents.items[at + 1]?.key;
    let to = lineAt(base + (isScalar(next) && next.range ? next.range[0] : frontmatter.length));
    const from = lineAt(base + key.range[0]);
    while (to - 1 > from && /^(#.*)?\r?$/.test(lines[to - 1] ?? '')) to--;
    out.set(String(key.value), { from, to });
  });
  return out;
}

const another = (text: string) =>
  `${text.replace(/\n*$/, '')} (edited)${/\n*$/.exec(text)?.[0] ?? ''}`;

interface Edit {
  readonly what: string;
  /** What is given for the field, and what it is then read as. */
  readonly given: unknown;
  readonly read: unknown;
  /** How the file's count of lines and its changed lines may differ, where it is certain. */
  readonly lines?: { readonly added: number; readonly changed: number };
  /**
   * Where the value stands on one line as it is: the text there that changes, and what to. The rest of the line, its quotes among it, is
   * then known.
   */
  readonly swap?: readonly [string, string];
}

/** Whether a value stands on one line of the file, so that changing it changes that line. */
const oneLine = (value: unknown) => typeof value !== 'string' || !value.includes('\n');

/** The first text, number or switch in a group, changed, and the path to it. */
function leafChanged(value: unknown): { value: unknown; leaf: unknown } | undefined {
  if (typeof value === 'string' && !isDate(value)) return { value: another(value), leaf: value };
  if (typeof value === 'number') return { value: value + 1, leaf: value };
  if (typeof value === 'boolean') return { value: !value, leaf: value };
  if (Array.isArray(value) || isRecord(value)) {
    for (const [key, item] of Object.entries(value)) {
      const changed = leafChanged(item);
      if (!changed) continue;
      const copy = Array.isArray(value) ? [...value] : { ...value };
      (copy as Record<string, unknown>)[key] = changed.value;
      return { value: copy, leaf: changed.leaf };
    }
  }
  return undefined;
}

/** One-field edits of a value, by its kind. `inFile` is how the field's lines are written. */
function editsOf(value: unknown, inFile: string[]): Edit[] {
  /** Whether the whole value stands on the key's line. */
  const single = inFile.length === 1;
  const same = { added: 0, changed: 1 };
  const standing = (from: string, to: string) =>
    single && from !== '' && inFile[0]?.includes(from) ? { swap: [from, to] as const } : {};
  if (isDate(value)) {
    // The day given alone: the file's time and offset stay.
    const read = ISO.test(value) ? value.replace(ISO, '2031-02-03') : '2031-02-03';
    // A date in words written bare is a text to the build, and what takes its place is quoted to stay one.
    const bare = !ISO.test(value) && !new RegExp(`["']${value}`).test(inFile[0] ?? '');
    const swap = standing(value, bare ? `"${read}"` : read);
    return [{ what: 'another day', given: '2031-02-03', read, lines: same, ...swap }];
  }
  if (typeof value === 'string') {
    const given = another(value);
    const known = single ? { lines: same, ...standing(value, given) } : {};
    return [{ what: 'more words', given, read: given, ...known }];
  }
  if (typeof value === 'number') {
    const swap = standing(String(value), String(value + 1));
    return [{ what: 'one more', given: value + 1, read: value + 1, lines: same, ...swap }];
  }
  if (typeof value === 'boolean') {
    const swap = standing(String(value), String(!value));
    return [{ what: 'the other', given: !value, read: !value, lines: same, ...swap }];
  }
  if (value === null) return [{ what: 'words', given: 'filled', read: 'filled' }];
  if (Array.isArray(value)) {
    const edits: Edit[] = [];
    const add = (what: string, given: unknown[], lines?: Edit['lines']) =>
      edits.push({ what, given, read: given, ...(lines ? { lines } : {}) });
    const words = value.every((item) => typeof item === 'string');
    if (words) {
      // One line more in a list down the page; one line changed in a list in brackets on one line.
      const block = !single && inFile.slice(1).every((line) => /^\s*- /.test(line));
      let more: Edit['lines'];
      if (block) more = { added: 1, changed: 0 };
      else if (single && value.length > 0) more = same;
      add('an item more', [...value, 'added'], more);
      if (value.length > 1) {
        let fewer: Edit['lines'];
        if (block) fewer = { added: -1, changed: 0 };
        else if (single) fewer = same;
        add('the first item gone', value.slice(1), fewer);
        add('the first item last', [...value.slice(1), value[0]], single ? same : undefined);
      }
      if (value.length > 0) {
        add(
          'the last item changed',
          [...value.slice(0, -1), another(value.at(-1) as string)],
          block || single ? same : undefined,
        );
      }
    } else {
      const changed = leafChanged(value);
      if (changed)
        add(
          'one part changed',
          changed.value as unknown[],
          oneLine(changed.leaf) ? same : undefined,
        );
      if (value.length > 1) add('the first item gone', value.slice(1));
      add('an item more', [...value, value.at(-1)]);
    }
    return edits;
  }
  const changed = leafChanged(value);
  if (!changed) return [];
  return [
    {
      what: 'one part changed',
      given: changed.value,
      read: changed.value,
      ...(oneLine(changed.leaf) ? { lines: same } : {}),
    },
  ];
}

/** The file with `fields` edited, held to changing only the lines from `from` up to `to`, and no byte of the body. */
function editWithin(
  data: Buffer,
  fields: Record<string, unknown>,
  model: Field[],
  span: { from: number; to: number },
  where: string,
) {
  const text = decode(data);
  const written = decode(writeEntry(data, { fields }, model));
  const before = text.split('\n');
  const after = written.split('\n');
  expect(after.slice(0, span.from), `${where}: lines before`).toEqual(before.slice(0, span.from));
  const rest = before.slice(span.to);
  expect(after.slice(after.length - rest.length), `${where}: lines after`).toEqual(rest);
  expect(splitEntry(written).body, `${where}: body`).toBe(splitEntry(text).body);
  if (text.includes('\r\n')) expect(written, `${where}: CRLF`).not.toMatch(/(^|[^\r])\n/);
  else expect(written, `${where}: no CR`).not.toContain('\r');
  expect(written.startsWith('\uFEFF'), `${where}: mark`).toBe(text.startsWith('\uFEFF'));
  expect(written.endsWith('\n'), `${where}: end`).toBe(text.endsWith('\n'));
  return { written, before, after };
}

describe('the corpus', () => {
  it(`is ${ENTRIES} entries, and holds no file that is not listed with its source’s licence`, () => {
    expect(entries).toHaveLength(ENTRIES);
    const root = join(CORPUS, 'files');
    const found = readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((each) => each.isFile() && each.name !== '.DS_Store')
      .map((each) => relative(root, join(each.parentPath, each.name)).split(sep).join('/'));
    expect(found.sort()).toEqual(listed.map((file) => file.name).sort());
    for (const source of sources) {
      expect(['MIT', 'Apache-2.0']).toContain(source.licence);
      expect(source.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(source.licenceFile.path).toMatch(/^LICENSE/);
      // The private sample site's content is never kept here.
      expect(source.repository).not.toMatch(/^sovereignfs\//);
    }
  });

  it.each(listed)('holds $name as its source has it', ({ name, sha, size }) => {
    const data = bytesOf(name);
    const blob = createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
    expect([data.length, blob]).toEqual([size, sha]);
  });

  it('gives the edits below hundreds of values to change, nearly all held to their exact lines', () => {
    const edits = entries.flatMap(({ name }) => {
      const data = bytesOf(name);
      const spans = spansOf(decode(data));
      return Object.entries(fieldsOf(data)).flatMap(([key, value]) => {
        const span = spans.get(key) as { from: number; to: number };
        return editsOf(value, decode(data).split('\n').slice(span.from, span.to));
      });
    });
    expect(edits.length).toBeGreaterThan(550);
    expect(edits.filter((edit) => edit.lines).length).toBeGreaterThan(520);
    expect(edits.filter((edit) => edit.swap).length).toBeGreaterThan(250);
  });

  describe.each(VARIANTS)('unedited, %s', (_, variant) => {
    it.each(entries)('writes $name back byte for byte', ({ name }) => {
      const data = encode(variant(decode(bytesOf(name))));
      expect(Buffer.from(writeEntry(data, {})).equals(data)).toBe(true);
      // Saved with every field and the body as they were read.
      const { body } = readEntry(data);
      const fields = fieldsOf(data);
      const saved = writeEntry(data, { fields, body }, modelOf(fields));
      expect(decode(saved)).toBe(decode(data));
      expect(Buffer.from(saved).equals(data)).toBe(true);
    });
  });

  describe.each([VARIANTS[0], VARIANTS[5]] as typeof VARIANTS)('edited, %s', (_, variant) => {
    it.each(entries)('changes only the edited field’s lines of $name', ({ name }) => {
      const data = encode(variant(decode(bytesOf(name))));
      const fields = fieldsOf(data);
      const model = modelOf(fields);
      const spans = spansOf(decode(data));
      expect([...spans.keys()]).toEqual(Object.keys(fields));
      for (const [key, value] of Object.entries(fields)) {
        const span = spans.get(key) as { from: number; to: number };
        const inFile = decode(data).split('\n').slice(span.from, span.to);
        for (const edit of editsOf(value, inFile)) {
          const where = `${key}, ${edit.what}`;
          const { written, before, after } = editWithin(
            data,
            { [key]: edit.given },
            model,
            span,
            where,
          );
          expect(fieldsOf(encode(written)), where).toEqual({ ...fields, [key]: edit.read });
          expect(written, where).not.toBe(decode(data));
          // A date is still a date to the site's build, and a text a text; only a value that was empty takes a new kind.
          if (value !== null) {
            expect(astroKinds(written), where).toEqual(astroKinds(decode(data)));
          }
          if (edit.lines) {
            const { added, changed } = edit.lines;
            expect(after.length - before.length, `${where}: lines added`).toBe(added);
            // Lines that are in one and not the other, counted as often as they stand there.
            const left = [...before];
            const fresh = after.filter((line) => {
              const at = left.indexOf(line);
              if (at >= 0) left.splice(at, 1);
              return at < 0;
            });
            expect(fresh, `${where}: ${fresh.join('|')}`).toHaveLength(
              changed + Math.max(added, 0),
            );
            if (edit.swap) {
              const [from, to] = edit.swap;
              expect(fresh, where).toEqual([before[span.from]?.replace(from, () => to)]);
            }
          }
        }
        // Removed: its lines go, and nothing else.
        const removed = editWithin(data, { [key]: undefined }, model, span, `${key}, removed`);
        const { [key]: _gone, ...others } = fields;
        expect(fieldsOf(encode(removed.written))).toEqual(others);
        expect(removed.after).toEqual([
          ...removed.before.slice(0, span.from),
          ...removed.before.slice(span.to),
        ]);
      }
    });

    it.each(entries)('adds a field to $name at the end of its frontmatter', ({ name }) => {
      const data = encode(variant(decode(bytesOf(name))));
      const text = decode(data);
      const { open, frontmatter, bom } = splitEntry(text);
      const fields = fieldsOf(data);
      const written = decode(writeEntry(data, { fields: { zz_new: 'a new field' } }));
      expect(fieldsOf(encode(written))).toEqual({ ...fields, zz_new: 'a new field' });
      const eol = text.includes('\r\n') ? '\r\n' : '\n';
      const line = `zz_new: a new field${eol}`;
      const at = bom.length + open.length + frontmatter.length;
      expect(written).toBe(
        open
          ? text.slice(0, at) + line + text.slice(at)
          : `${bom}---${eol}${line}---${eol}${text.slice(bom.length)}`,
      );
    });

    it.each(entries)('changes only the body of $name when the body is edited', ({ name }) => {
      const data = encode(variant(decode(bytesOf(name))));
      const text = decode(data);
      const { body } = readEntry(data);
      const eol = text.includes('\r\n') ? '\r\n' : '\n';
      // As an editor gives it back: every line break a line feed, a line added at the end.
      const had = body.replaceAll('\r\n', '\n').replace(/\n$/, '');
      const written = decode(writeEntry(data, { body: `${had}${had && '\n'}Added.\n` }));
      const end = text.endsWith('\n') ? eol : '';
      const before = text.slice(0, text.length - end.length);
      // An entry with no body gets its first line where the body begins.
      expect(written).toBe(`${before}${eol}Added.${end}`);
    });
  });
});
