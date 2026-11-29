import type { Field } from '../site/schema';
import { dateText } from './dates';
import { EntryError } from './error';
import { parseFrontmatter, rewrite, type Parsed } from './frontmatter';
import { fieldNamed } from './render';
import { isRecord, same } from './values';

/**
 * **An entry's file, read and written faithfully** (DESIGN.md §7.2): YAML frontmatter between `---` lines, then the body. A file is written
 * back byte for byte except where it was edited: the body is kept as it is unless the body itself was edited, an edit of a field changes
 * that field's lines, and line endings, a final newline and a byte order mark are kept. Nothing of the file is executed. Pure.
 */
export { EntryError, type EntryErrorKind } from './error';

/** A file's text in its parts, which put end to end are the text. */
export interface Parts {
  /** The byte order mark, where the file begins with one. */
  readonly bom: string;
  /** The line of dashes that opens the frontmatter, with any empty lines before it; nothing where the file has no frontmatter. */
  readonly open: string;
  readonly frontmatter: string;
  /** The line that closes it. */
  readonly close: string;
  readonly body: string;
  /** Between `+++` lines, which Astro reads as TOML. */
  readonly toml: boolean;
}

/** Why a file's fields cannot be read: it has TOML, YAML with a fault, a list or a word where keys belong, or too much of it. */
export type FrontmatterProblem = 'toml' | 'yaml' | 'not_a_mapping' | 'too_large';

export interface Entry {
  /** The frontmatter's values by key, dates as the file writes them; empty where there is none, nothing where it cannot be read. */
  readonly fields: Readonly<Record<string, unknown>> | undefined;
  readonly problem?: FrontmatterProblem;
  /** Everything after the frontmatter, exactly. */
  readonly body: string;
}

export interface EntryEdit {
  /** The fields that change, each with its whole new value. A name left out is not touched, and `undefined` removes the field. */
  readonly fields?: Readonly<Record<string, unknown>>;
  /** The body, where it was edited. */
  readonly body?: string;
}

/*
 * Frontmatter is where Astro finds it (`@astrojs/internal-helpers`, `frontmatter.ts`), so that an edit never lands in what the site's
 * build reads as the body: three dashes at the file's start, or after lines of white space alone, whatever follows them on their line
 * being part of what they open; and the first later line that starts with three dashes closes it.
 */
const OPENING = /^(?:\s*\n)?(---|\+\+\+)(?:[ \t]*\r?\n)?/;
const CLOSING = /\n(?:---|\+\+\+)/g;
const CLOSING_LINE = /^(?:---|\+\+\+)(?:[ \t]*(?:\r?\n|$))?/;
/** So deep may a given value hold values. */
const DEEPEST = 32;

export function splitEntry(text: string): Parts {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const rest = text.slice(bom.length);
  const none = { bom, open: '', frontmatter: '', close: '', body: rest, toml: false };
  const opening = OPENING.exec(rest);
  if (!opening) return none;
  const [open, mark = ''] = opening;
  CLOSING.lastIndex = open.indexOf(mark) + mark.length;
  const closing = CLOSING.exec(rest);
  if (!closing) return none;
  const at = closing.index + 1;
  const close = CLOSING_LINE.exec(rest.slice(at))?.[0] ?? '';
  return {
    bom,
    open: rest.slice(0, Math.min(open.length, at)),
    frontmatter: rest.slice(open.length, at),
    close,
    body: rest.slice(at + close.length),
    toml: mark === '+++',
  };
}

function decode(bytes: Uint8Array): string {
  try {
    // The byte order mark stays in the text, to be written back.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new EntryError('encoding');
  }
}

const readFrontmatter = (parts: Parts) =>
  parts.toml ? { problem: 'toml' as const } : parseFrontmatter(parts.frontmatter);

export function readEntry(bytes: Uint8Array): Entry {
  const parts = splitEntry(decode(bytes));
  const read = readFrontmatter(parts);
  return 'problem' in read
    ? { fields: undefined, problem: read.problem, body: parts.body }
    : { fields: read.values, body: parts.body };
}

/** The line break most of a text's lines end with, or nothing where it has none. */
function lineBreak(text: string): '\r\n' | '\n' | undefined {
  const all = text.split('\n').length - 1;
  if (all === 0) return undefined;
  return (text.split('\r\n').length - 1) * 2 > all ? '\r\n' : '\n';
}

const unwellFormed = (text: string) => /\p{Surrogate}/u.test(text);

/** A value given for a field, as it is to be read back: a date in the file's form, and line breaks as YAML reads them. */
function valueFor(
  value: unknown,
  had: unknown,
  field: Field | undefined,
  name: string,
  depth: number,
): unknown {
  if (value !== undefined && same(value, had)) return had;
  if (depth > DEEPEST) throw new EntryError('value', name);
  if (value === null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') {
    if (unwellFormed(value)) throw new EntryError('value', name);
    const text = value.replace(/\r\n?/g, '\n');
    if (field?.type !== 'date' || text === had) return text;
    const date = dateText(text, had, field.time === true);
    if (date === undefined) throw new EntryError('date', name);
    return date;
  }
  if (Array.isArray(value)) {
    return Array.from(value, (item: unknown, at) =>
      valueFor(item, Array.isArray(had) ? had[at] : undefined, undefined, name, depth + 1),
    );
  }
  if (isRecord(value)) {
    const fields = field?.type === 'object' ? field.fields : undefined;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => {
          if (unwellFormed(key)) throw new EntryError('value', name);
          const before = isRecord(had) && Object.hasOwn(had, key) ? had[key] : undefined;
          return [key, valueFor(item, before, fieldNamed(fields, key), name, depth + 1)];
        }),
    );
  }
  throw new EntryError('value', name);
}

/** What the frontmatter is to say after an edit. */
function valuesAfter(
  current: Record<string, unknown>,
  edit: Readonly<Record<string, unknown>>,
  fields: readonly Field[],
): Record<string, unknown> {
  const out = new Map(Object.entries(current));
  for (const [name, value] of Object.entries(edit)) {
    if (value === undefined) out.delete(name);
    else {
      if (unwellFormed(name)) throw new EntryError('value', name);
      out.set(name, valueFor(value, out.get(name), fieldNamed(fields, name), name, 0));
    }
  }
  return Object.fromEntries(out);
}

/** The frontmatter with the values changed, held to saying exactly that when it is read again. */
function changedFrontmatter(
  source: string,
  read: Parsed,
  target: Record<string, unknown>,
  fields: readonly Field[],
  eol: string,
): string {
  // Once more with no blocks, should a block not say what was meant.
  for (const blocks of [true, false]) {
    const written = rewrite(source, read, target, fields, eol, blocks);
    const again = parseFrontmatter(written);
    if (!('problem' in again) && same(again.values, target)) return written;
  }
  throw new EntryError('unwritable');
}

interface Line {
  readonly text: string;
  readonly end: string;
}

function linesOf(text: string): Line[] {
  const parts = text.split(/(\r\n|\n)/);
  const out: Line[] = [];
  for (let at = 0; at < parts.length; at += 2) {
    out.push({ text: parts[at] ?? '', end: parts[at + 1] ?? '' });
  }
  return out;
}

/** The edited text with the file's line breaks: the lines at its start and end that did not change keep theirs, others take `eol`. */
function withLineBreaks(original: string, edited: string, eol: string): string {
  const had = linesOf(original);
  const now = edited.split(/\r\n|\n/);
  const most = Math.min(had.length, now.length);
  let head = 0;
  while (head < most && had[head]?.text === now[head]) head++;
  let tail = 0;
  while (tail < most - head && had[had.length - 1 - tail]?.text === now[now.length - 1 - tail])
    tail++;
  return now
    .map((text, at) => {
      if (at === now.length - 1) return text;
      let kept: Line | undefined;
      if (at < head) kept = had[at];
      else if (at >= now.length - tail) kept = had[had.length - (now.length - at)];
      return text + (kept?.end || eol);
    })
    .join('');
}

const unixBreaks = (text: string) => text.replaceAll('\r\n', '\n');

/** The body as it is to be written, `file` being the whole text it comes from. */
function changedBody(parts: Parts, edited: string, file: string): string {
  if (unwellFormed(edited)) throw new EntryError('value');
  // An editor that gives back other line breaks has edited nothing.
  if (unixBreaks(edited) === unixBreaks(parts.body)) return parts.body;
  const eol = lineBreak(parts.body) ?? lineBreak(file) ?? '\n';
  const body = withLineBreaks(parts.body, edited, eol);
  if (body === '' || file === '') return body;
  const last = /\r?\n$/.exec(file)?.[0];
  if (last === undefined) return body.replace(/(\r?\n)+$/, '');
  return body.endsWith('\n') ? body : body + last;
}

/**
 * The file with an edit made to it, `fields` being its collection's, which say which values are dates. With nothing edited, or with every
 * value as it is, the same bytes. What cannot be written without changing more than was edited is refused (`EntryError`), never guessed.
 */
export function writeEntry(
  bytes: Uint8Array,
  edit: EntryEdit,
  fields: readonly Field[] = [],
): Uint8Array {
  const text = decode(bytes);
  const parts = splitEntry(text);
  let { open, frontmatter, close } = parts;

  if (edit.fields && Object.keys(edit.fields).length > 0) {
    const read = readFrontmatter(parts);
    if ('problem' in read) throw new EntryError('frontmatter');
    const target = valuesAfter(read.values, edit.fields, fields);
    if (!same(read.values, target)) {
      const eol = lineBreak(open) ?? lineBreak(text) ?? '\n';
      frontmatter = changedFrontmatter(frontmatter, read, target, fields, eol);
      if (!open) [open, close] = [`---${eol}`, `---${eol}`];
    }
  }

  const body = edit.body === undefined ? parts.body : changedBody(parts, edit.body, text);
  // Where the closing dashes ended the file, a new body starts on a line of its own.
  if (parts.body === '' && body !== '' && close !== '' && !close.endsWith('\n')) {
    close += lineBreak(open) ?? '\n';
  }

  const out = parts.bom + open + frontmatter + close + body;
  // The parts must be found again where they were put: a body may not make a frontmatter of itself, for one.
  const again = splitEntry(out);
  if (again.frontmatter !== frontmatter || again.body !== body) throw new EntryError('unwritable');
  return new TextEncoder().encode(out);
}
