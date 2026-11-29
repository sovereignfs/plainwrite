import { isMap, isNode, isPair, isScalar, isSeq, parseDocument, visit } from 'yaml';
import type { Document, Node, Pair, Scalar, YAMLMap, YAMLSeq } from 'yaml';
import type { Field } from '../site/schema';
import { EntryError } from './error';
import {
  afterColon,
  afterDash,
  fieldNamed,
  flowText,
  keyText,
  type Layout,
  readsAsDate,
  scalarText,
  type Style,
} from './render';
import { isRecord, same } from './values';

/**
 * **An edit changes the nodes of the fields that changed and nothing else** (DESIGN.md §7.2). A frontmatter is never written out again from
 * what was parsed, which loses the file's spacing, indentation and line breaks: the parsed document only says where each node stands, and
 * the text of the nodes that changed is replaced in the text as it is. Whether the result says what was meant is checked by whoever calls
 * (`file.ts`), by reading it again. Pure.
 */
export interface Parsed {
  readonly document: Document;
  readonly values: Record<string, unknown>;
}

/**
 * Far above any frontmatter written by hand. Parsing takes time with the square of the count of keys, so this keeps the worst of it to about
 * a second.
 */
export const LARGEST_FRONTMATTER = 64 * 1024;
/** So deep may values hold values. */
const DEEPEST = 32;
/** So long may a list be for its items to be matched one by one; a longer one that changes is written again. */
const LONGEST_LIST = 1000;

/** Whether values hold values more deeply than any written by hand: an alias can make a value hold itself, without end. */
function tooDeep(value: unknown, left: number): boolean {
  if (typeof value !== 'object' || value === null) return false;
  return left === 0 || Object.values(value).some((each) => tooDeep(each, left - 1));
}

/** A frontmatter's YAML as a document and its values, or why it has none. Nothing in it is executed: it is read as text. */
export function parseFrontmatter(
  source: string,
): Parsed | { readonly problem: 'yaml' | 'not_a_mapping' | 'too_large' } {
  if (source.length > LARGEST_FRONTMATTER) return { problem: 'too_large' };
  try {
    const document = parseDocument(source, {
      keepSourceTokens: true,
      logLevel: 'error',
      prettyErrors: false,
    });
    if (document.errors.length > 0) return { problem: 'yaml' };
    // No aliases followed far, so that a file made of them cannot grow without end.
    const values = document.toJS({ maxAliasCount: 20 }) as unknown;
    if (values === null) return { document, values: {} };
    if (!isMap(document.contents) || !isRecord(values)) return { problem: 'not_a_mapping' };
    if (tooDeep(values, DEEPEST)) return { problem: 'yaml' };
    return { document, values };
  } catch {
    return { problem: 'yaml' };
  }
}

interface Splice {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** Where a node that changes stands. */
type Place =
  /** The value of a key of a block mapping. */
  | { readonly kind: 'pair'; readonly keyEnd: number; readonly indent: string }
  /** An item of a block list. */
  | { readonly kind: 'item'; readonly dash: number; readonly indent: string }
  /** Inside brackets or braces. */
  | { readonly kind: 'flow' };

interface Comment {
  readonly offset: number;
  readonly text: string;
}

const unwritable = () => new EntryError('unwritable');

function range(node: unknown): readonly [number, number] {
  const found = (node as Node | null | undefined)?.range;
  if (!found) throw unwritable();
  return [found[0], found[1]];
}

const isEmptyNode = (node: unknown) => {
  const [start, end] = range(node);
  return start === end;
};

const isFlow = (node: YAMLMap | YAMLSeq) => node.flow === true;

/** Where a key's colon ends, or nothing where none follows it on its line. */
function afterKey(source: string, keyEnd: number): number | undefined {
  const colon = /[ \t]*:/y;
  colon.lastIndex = keyEnd;
  return colon.test(source) ? colon.lastIndex : undefined;
}

/** Where the last character of a node's own text ends: comments and empty lines after it are not part of it. */
function endOf(source: string, node: unknown): number {
  if (isMap(node) && !isFlow(node)) {
    const last = node.items.at(-1);
    if (last) return pairEnd(source, last);
  }
  if (isSeq(node) && !isFlow(node)) {
    const last = node.items.at(-1);
    if (isNode(last)) {
      // An item with nothing in it ends with its dash.
      return Math.max(endOf(source, last), (dashesOf(node)?.at(-1) ?? -1) + 1);
    }
  }
  return range(node)[1];
}

function pairEnd(source: string, pair: Pair): number {
  if (isNode(pair.value) && !isEmptyNode(pair.value)) return endOf(source, pair.value);
  const keyEnd = range(pair.key)[1];
  return afterKey(source, keyEnd) ?? keyEnd;
}

const nameOf = (key: unknown) => (isScalar(key) ? String(key.value ?? '') : undefined);

/** Every comment of a parsed document, by where it stands. */
function commentsOf(token: unknown, out: Comment[]): Comment[] {
  if (Array.isArray(token)) {
    for (const each of token) commentsOf(each, out);
  } else if (typeof token === 'object' && token !== null) {
    const { type, offset, source } = token as {
      type?: unknown;
      offset?: unknown;
      source?: unknown;
    };
    if (type === 'comment' && typeof offset === 'number' && typeof source === 'string') {
      out.push({ offset, text: source });
    }
    for (const value of Object.values(token)) {
      if (typeof value === 'object') commentsOf(value, out);
    }
  }
  return out;
}

/** The offsets of a block list's dashes, one for each item. */
function dashesOf(node: YAMLSeq): number[] | undefined {
  const token = (node as { srcToken?: unknown }).srcToken as
    { type?: string; items?: { start: { type: string; offset: number }[] }[] } | undefined;
  if (token?.type !== 'block-seq' || !token.items) return undefined;
  const dashes = token.items.flatMap((item) =>
    item.start.filter((each) => each.type === 'seq-item-ind').map((each) => each.offset),
  );
  return dashes.length === node.items.length ? dashes : undefined;
}

/** Where the blocks end that take the empty lines after them (`|+`). */
function keptEndsOf(source: string, document: Document): Set<number> {
  const ends = new Set<number>();
  visit(document, {
    Scalar(_, node) {
      const [start, end] = range(node);
      if (/^[|>][1-9]?\+/.test(source.slice(start, end))) ends.add(end);
    },
  });
  return ends;
}

/** The items two lists have in common, in the order of both, as pairs of their places. */
function common(one: readonly unknown[], other: readonly unknown[]): [number, number][] {
  // A table of every pair, and for a list too long for one, only what is the same at the start.
  if (one.length * other.length > 250_000) {
    const out: [number, number][] = [];
    while (
      out.length < Math.min(one.length, other.length) &&
      same(one[out.length], other[out.length])
    ) {
      out.push([out.length, out.length]);
    }
    return out;
  }
  const longest = Array.from({ length: one.length + 1 }, () =>
    new Array<number>(other.length + 1).fill(0),
  );
  const at = (i: number, j: number) => longest[i]?.[j] ?? 0;
  for (let i = one.length - 1; i >= 0; i--) {
    for (let j = other.length - 1; j >= 0; j--) {
      const row = longest[i] as number[];
      row[j] = same(one[i], other[j]) ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < one.length && j < other.length;) {
    if (same(one[i], other[j]) && at(i, j) === at(i + 1, j + 1) + 1) out.push([i++, j++]);
    else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  return out;
}

class Rewriter {
  private readonly splices: Splice[] = [];
  private readonly comments: readonly Comment[];
  private readonly keptEnds: ReadonlySet<number>;

  constructor(
    private readonly source: string,
    document: Document,
    private readonly layout: Layout,
  ) {
    this.comments = commentsOf((document.contents as { srcToken?: unknown } | null)?.srcToken, []);
    this.keptEnds = keptEndsOf(source, document);
  }

  result(): string {
    // In the order of the text; where text is put in at a place that is also cut, it is put in first.
    const ordered = [...this.splices].sort(
      (a, b) => a.start - b.start || Number(a.end > a.start) - Number(b.end > b.start),
    );
    let out = '';
    let at = 0;
    for (const { start, end, text } of ordered) {
      if (start < at) throw unwritable();
      out += this.source.slice(at, start) + text;
      at = end;
    }
    return out + this.source.slice(at);
  }

  private splice(start: number, end: number, text: string) {
    this.splices.push({ start, end, text });
  }

  /** Takes lines out. The empty lines after them go too where a block before would otherwise take them into its text. */
  private cut(start: number, end: number) {
    let to = end;
    if (this.keptEnds.has(start)) {
      const empty = /[ \t]*\r?\n/y;
      for (empty.lastIndex = to; empty.test(this.source);) to = empty.lastIndex;
    }
    this.splice(start, to, '');
  }

  private lineStart(at: number): number {
    return at === 0 ? 0 : this.source.lastIndexOf('\n', at - 1) + 1;
  }

  /** The start of the line after the one that `at` ends or stands in. */
  private lineEnd(at: number): number {
    if (at > 0 && this.source[at - 1] === '\n') return at;
    const next = this.source.indexOf('\n', at);
    return next < 0 ? this.source.length : next + 1;
  }

  private alone(at: number): boolean {
    return /^[ \t]*$/.test(this.source.slice(this.lineStart(at), at));
  }

  private column(at: number): string {
    return ' '.repeat(at - this.lineStart(at));
  }

  /** A comment on the rest of the line at `at`, with the space before it. */
  private trailing(at: number): string {
    const pattern = /[ \t]*#[^\r\n]*/y;
    pattern.lastIndex = at;
    return pattern.exec(this.source)?.[0] ?? '';
  }

  pairText(name: string, value: unknown, field: Field | undefined, indent: string): string {
    return `${indent}${keyText(name)}:${afterColon(value, field, indent, undefined, this.layout)}${this.layout.eol}`;
  }

  /** A block mapping: keys removed lose their lines, changed ones are edited in place, and new ones follow the last. */
  map(
    node: YAMLMap,
    current: Record<string, unknown>,
    target: Record<string, unknown>,
    fields: readonly Field[] | undefined,
    top: boolean,
  ) {
    for (const pair of node.items) {
      const name = nameOf(pair.key);
      if (name === undefined) continue;
      const start = range(pair.key)[0];
      if (!Object.hasOwn(target, name)) {
        if (!this.alone(start)) throw unwritable();
        this.cut(this.lineStart(start), this.lineEnd(pairEnd(this.source, pair)));
      } else if (!same(current[name], target[name])) {
        this.update(pair.value, current[name], target[name], fieldNamed(fields, name), {
          kind: 'pair',
          keyEnd: range(pair.key)[1],
          indent: this.column(start),
        });
      }
    }
    const added = Object.keys(target).filter((name) => !Object.hasOwn(current, name));
    const first = node.items[0];
    const last = node.items.at(-1);
    if (added.length === 0 || !first || !last) return;
    // At the top, after whatever comments end the frontmatter.
    const at = top ? this.source.length : this.lineEnd(pairEnd(this.source, last));
    const indent = this.column(range(first.key)[0]);
    this.splice(
      at,
      at,
      added
        .map((name) => this.pairText(name, target[name], fieldNamed(fields, name), indent))
        .join(''),
    );
  }

  private update(
    node: unknown,
    current: unknown,
    target: unknown,
    field: Field | undefined,
    place: Place,
  ) {
    const fields = field?.type === 'object' ? field.fields : undefined;
    if (isMap(node) && isRecord(current) && isRecord(target)) {
      if (isFlow(node)) return this.flow(node, current, target, fields);
      const first = node.items[0];
      // A first key on its list item's own line cannot lose its line: the item is written again.
      const keeps =
        first &&
        (this.alone(range(first.key)[0]) || Object.hasOwn(target, nameOf(first.key) ?? ''));
      if (keeps && Object.keys(target).length > 0) {
        return this.map(node, current, target, fields, false);
      }
    }
    if (isSeq(node) && Array.isArray(current) && Array.isArray(target)) {
      if (isFlow(node)) return this.flow(node, current, target, fields);
      const dashes = dashesOf(node);
      const matched = Math.max(current.length, target.length) <= LONGEST_LIST;
      if (dashes && matched && dashes.every((dash) => this.alone(dash)) && target.length > 0) {
        return this.list(node, dashes, current, target);
      }
    }
    if (isScalar(node) && !isEmptyNode(node) && (target === null || typeof target !== 'object')) {
      return this.scalar(node, current, target, field, place);
    }
    this.replace(node, target, field, place);
  }

  /**
   * A value written in place of another, quoted as that one was, and of its kind to the site's build: what Astro reads as a date stays a
   * date, and a text stays a text, quoted where bare it would be read as one. Only in place of no text does the field say which.
   */
  private written(
    node: Scalar,
    current: unknown,
    target: unknown,
    field: Field | undefined,
    where: { flow: boolean; indent: string },
  ): string {
    const [start, end] = range(node);
    const style = node.type as Style;
    const date =
      typeof current === 'string'
        ? style === 'PLAIN' && readsAsDate(this.source.slice(start, end))
        : field?.type === 'date';
    return scalarText(target, style, { ...where, date }, this.layout);
  }

  /** One value in place of another. */
  private scalar(
    node: Scalar,
    current: unknown,
    target: unknown,
    field: Field | undefined,
    place: Place,
  ) {
    const [start, end] = range(node);
    const { eol } = this.layout;
    const style = node.type as Style;
    const flow = place.kind === 'flow';
    const indent = place.kind === 'flow' ? '' : place.indent;
    const text = this.written(node, current, target, field, { flow, indent });
    const [first = '', ...rest] = text.split(eol);
    if (style === 'BLOCK_LITERAL' || style === 'BLOCK_FOLDED') {
      // A block's range takes its last line break; a comment on its first line stays on the first line.
      const written = this.source.slice(start, end);
      const header = written.slice(0, written.indexOf('\n')).replace(/\r$/, '');
      const comment = /[ \t]+#.*$/.exec(header)?.[0] ?? '';
      this.splice(start, end, [first + comment, ...rest].join(eol) + eol);
    } else if (/^[|>]/.test(text)) {
      // A comment after the old value goes to the block's first line: after its last it would be part of the text.
      const comment = this.trailing(end);
      this.splice(start, end + comment.length, [first + comment, ...rest].join(eol));
    } else {
      this.splice(start, end, text);
    }
  }

  /** A whole value in place of one of another shape. Comments inside what is replaced are kept. */
  private replace(node: unknown, target: unknown, field: Field | undefined, place: Place) {
    const style = isScalar(node) ? (node.type as Style) : undefined;
    if (place.kind === 'flow') {
      const [start, end] = range(node);
      this.splice(start, end, flowText(target, field, style, this.layout));
      return;
    }
    let from: number;
    if (place.kind === 'item') from = place.dash + 1;
    else {
      const found = afterKey(this.source, place.keyEnd);
      if (found === undefined) throw unwritable();
      from = found;
    }
    let to = isNode(node) && !isEmptyNode(node) ? Math.max(from, endOf(this.source, node)) : from;
    // The line break that ends the old value stays.
    while (to > from && /[\r\n]/.test(this.source[to - 1] ?? '')) to--;

    let rendered =
      place.kind === 'pair'
        ? afterColon(target, field, place.indent, style, this.layout)
        : afterDash(target, field, place.indent, style, this.layout);
    const { eol } = this.layout;
    const onFirstLine = (offset: number) => !this.source.slice(from, offset).includes('\n');
    const kept = this.comments.filter(({ offset }) => offset >= from && offset < to);
    // A comment after the old value belongs to the first line of the new one: left where it is, it would follow the last line of a list or
    // a block, or become part of its text.
    const after = this.trailing(to);
    const first =
      kept
        .filter(({ offset }) => onFirstLine(offset))
        .map(({ text }) => ` ${text}`)
        .join('') + after;
    if (first) {
      const [head = '', ...rest] = rendered.split(eol);
      rendered = [head + first, ...rest].join(eol);
    }
    const others = kept
      .filter(({ offset }) => !onFirstLine(offset))
      .map(({ text }) => `${eol}${place.indent}${place.kind === 'pair' ? '  ' : ''}${text}`)
      .join('');
    this.splice(from, to + after.length, rendered + others);
  }

  /** A list or mapping in brackets: changed in place where it keeps its shape, and otherwise written again from its own parts. */
  flow(
    node: YAMLMap | YAMLSeq,
    current: unknown,
    target: unknown,
    fields: readonly Field[] | undefined,
  ) {
    const list = isSeq(node);
    const items = node.items as unknown[];
    const parts = items.map((item) => {
      if (!isPair(item)) {
        if (!list) throw unwritable();
        const [start, end] = range(item);
        return { name: undefined, node: item, start, keyEnd: start, end };
      }
      if (list) throw unwritable();
      const [start, keyEnd] = range(item.key);
      const end = isNode(item.value) ? range(item.value)[1] : keyEnd;
      return { name: nameOf(item.key), node: item.value, start, keyEnd, end };
    });

    if (Array.isArray(current) && Array.isArray(target) && current.length === target.length) {
      parts.forEach((part, at) => {
        if (!same(current[at], target[at])) {
          this.update(part.node, current[at], target[at], undefined, { kind: 'flow' });
        }
      });
      return;
    }
    const record = isRecord(current) && isRecord(target) ? { current, target } : undefined;
    if (
      record &&
      parts.every((part) => part.name !== undefined && isNode(part.node)) &&
      same(Object.keys(record.current).sort(), Object.keys(record.target).sort())
    ) {
      for (const part of parts) {
        const name = part.name as string;
        if (!same(record.current[name], record.target[name])) {
          this.update(
            part.node,
            record.current[name],
            record.target[name],
            fieldNamed(fields, name),
            { kind: 'flow' },
          );
        }
      }
      return;
    }

    const [start, end] = range(node);
    // Written again, a comment between the items would have no place.
    if (this.comments.some(({ offset }) => offset >= start && offset < end)) throw unwritable();
    const slice = (from: number, to: number) => this.source.slice(from, to);
    const [one, two] = parts;
    const last = parts.at(-1);
    const open = one ? slice(start, one.start) : list ? '[' : '{ ';
    const close = last ? slice(last.end, end) : list ? ']' : ' }';
    const between = one && two ? slice(one.end, two.start) : ', ';
    let written: string[];
    if (Array.isArray(current) && Array.isArray(target)) {
      const quoting = parts
        .map((part) => (isScalar(part.node) ? (part.node.type as Style) : undefined))
        .filter(Boolean)
        .at(-1);
      const used = new Set<number>();
      written = target.map((value) => {
        const at =
          current.length > LONGEST_LIST
            ? -1
            : current.findIndex((had, i) => !used.has(i) && same(had, value));
        const part = parts[at];
        if (!part) return flowText(value, undefined, quoting, this.layout);
        used.add(at);
        return slice(part.start, part.end);
      });
    } else if (record) {
      const had = parts.flatMap((part) => {
        const name = part.name;
        if (name === undefined || !Object.hasOwn(record.target, name)) return [];
        if (same(record.current[name], record.target[name])) return [slice(part.start, part.end)];
        const next = record.target[name];
        const value =
          isScalar(part.node) && (next === null || typeof next !== 'object')
            ? this.written(part.node, record.current[name], next, fieldNamed(fields, name), {
                flow: true,
                indent: '',
              })
            : flowText(next, fieldNamed(fields, name), undefined, this.layout);
        return [`${slice(part.start, part.keyEnd)}: ${value}`];
      });
      const added = Object.entries(record.target)
        .filter(([name]) => !Object.hasOwn(record.current, name))
        .map(
          ([name, value]) =>
            `${keyText(name)}: ${flowText(value, fieldNamed(fields, name), undefined, this.layout)}`,
        );
      written = [...had, ...added];
    } else {
      throw unwritable();
    }
    const empty = list ? '[]' : '{}';
    this.splice(start, end, written.length ? open + written.join(between) + close : empty);
  }

  /**
   * A block list: the items it keeps stay as they are, an item that only moved takes its own lines with it, one that changed is edited in
   * place, and the others are removed or put in.
   */
  private list(node: YAMLSeq, dashes: number[], current: unknown[], target: unknown[]) {
    const lines = node.items.map((item, at) => {
      const dash = dashes[at] as number;
      return {
        start: this.lineStart(dash),
        end: this.lineEnd(
          Math.max(dash + 1, isEmptyNode(item) ? dash + 1 : endOf(this.source, item)),
        ),
      };
    });
    const kept = new Map(common(current, target).map(([i, j]) => [j, i]));
    const used = new Set(kept.values());
    const movedFrom = new Map<number, number>();
    target.forEach((value, j) => {
      if (kept.has(j)) return;
      const i = current.findIndex((had, at) => !used.has(at) && same(had, value));
      if (i >= 0) {
        movedFrom.set(j, i);
        used.add(i);
      }
    });
    // Between two items kept, what is left of the old and of the new is one item changed into another.
    const changed = new Map<number, number>();
    let after = -1;
    let from = 0;
    for (const [j, i] of [
      ...[...kept].sort(([a], [b]) => a - b),
      [target.length, current.length],
    ] as [number, number][]) {
      const old = current.map((_, at) => at).filter((at) => at > after && at < i && !used.has(at));
      const now = target
        .map((_, at) => at)
        .filter((at) => at >= from && at < j && !movedFrom.has(at));
      now.slice(0, old.length).forEach((at, n) => changed.set(at, old[n] as number));
      [after, from] = [i, j + 1];
    }

    const staying = new Set([...kept.values(), ...changed.values()]);
    lines.forEach(({ start, end }, i) => {
      if (!staying.has(i)) this.cut(start, end);
    });
    const quoting = node.items
      .map((item) => (isScalar(item) ? (item.type as Style) : undefined))
      .filter(Boolean)
      .at(-1);
    const indent = this.column(dashes[0] as number);
    let at = (lines[0] as { start: number }).start;
    let pending = '';
    const flush = () => {
      if (pending) this.splice(at, at, pending);
      pending = '';
    };
    target.forEach((value, j) => {
      const stays = kept.get(j) ?? changed.get(j);
      if (stays !== undefined) {
        flush();
        at = (lines[stays] as { end: number }).end;
        if (changed.has(j)) {
          const dash = dashes[stays] as number;
          this.update(node.items[stays], current[stays], value, undefined, {
            kind: 'item',
            dash,
            indent: `${this.column(dash)}  `,
          });
        }
        return;
      }
      const moved = lines[movedFrom.get(j) ?? -1];
      pending += moved
        ? this.source.slice(moved.start, moved.end)
        : `${indent}-${afterDash(value, undefined, `${indent}  `, quoting, this.layout)}${this.layout.eol}`;
    });
    flush();
  }
}

/** The way the file lays out its lists, for a new one. */
function layoutOf(source: string, document: Document, eol: string, blocks: boolean): Layout {
  let listIndent: number | undefined;
  let bracketed = false;
  const visit = (node: unknown) => {
    if (isMap(node)) {
      for (const pair of node.items) {
        const { key, value } = pair;
        if (listIndent === undefined && isSeq(value) && !isFlow(value) && isNode(key)) {
          const dash = dashesOf(value)?.[0];
          const column = (at: number) => at - (source.lastIndexOf('\n', at - 1) + 1);
          if (dash !== undefined) {
            listIndent = Math.max(0, column(dash) - (key.range?.[0] ? column(key.range[0]) : 0));
          }
        }
        visit(value);
      }
    } else if (isSeq(node)) {
      if (isFlow(node)) bracketed = true;
      node.items.forEach(visit);
    }
  };
  visit(document.contents);
  return {
    eol,
    listIndent: listIndent ?? 2,
    bracketLists: bracketed && listIndent === undefined,
    blocks,
  };
}

/**
 * The frontmatter `source` with its values made into `target`. `blocks` says whether a text of several lines may be written as a block.
 */
export function rewrite(
  source: string,
  { document, values }: Parsed,
  target: Record<string, unknown>,
  fields: readonly Field[],
  eol: string,
  blocks: boolean,
): string {
  const rewriter = new Rewriter(source, document, layoutOf(source, document, eol, blocks));
  const { contents } = document;
  if (!contents) {
    // Nothing yet, or only comments.
    const added = Object.entries(target).map(([name, value]) =>
      rewriter.pairText(name, value, fieldNamed(fields, name), ''),
    );
    return source + added.join('');
  }
  if (!isMap(contents)) throw unwritable();
  if (isFlow(contents)) rewriter.flow(contents, values, target, fields);
  else rewriter.map(contents, values, target, fields, true);
  return rewriter.result();
}
