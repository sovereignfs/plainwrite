import { Document, parseDocument, Scalar } from 'yaml';
import type { Field } from '../site/schema';
import { isRecord } from './values';

/**
 * Values written as YAML, for the parts of a frontmatter that are edited (`frontmatter.ts`). A text keeps the way the file quoted it, and
 * is written bare only where YAML 1.2 and YAML 1.1 both take it for that text. Plainwrite reads 1.2; Astro reads 1.2 with 1.1's dates
 * (`@astrojs/internal-helpers`, `yaml.ts`), and other readers take 1.1's words, such as `yes` and `off`, for more than words. Pure.
 */
export interface Layout {
  readonly eol: string;
  /** How far a list under a key stands in from the key, in the file's way. */
  readonly listIndent: number;
  /** Whether a new list is written in brackets, the file's other lists being so. */
  readonly bracketLists: boolean;
  /** Whether a text of several lines may be written as a block. */
  readonly blocks: boolean;
}

/** How the file writes a text. */
export type Style = Scalar.Type | undefined;

/** Characters that stand in no line of a file unescaped, a line break apart. */
// eslint-disable-next-line no-control-regex -- control characters are what it looks for
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029\uFEFF\ufffe\uffff]/;

function readAs(text: string, version: '1.1' | '1.2'): unknown {
  try {
    const document = parseDocument(text, { version, logLevel: 'error' });
    if (document.errors.length > 0 || document.warnings.length > 0) return undefined;
    return document.toJS({ maxAliasCount: 0 }) as unknown;
  } catch {
    return undefined;
  }
}

const valueOf = (read: unknown, flow: boolean): unknown => {
  if (flow) return Array.isArray(read) && read.length === 1 ? read[0] : undefined;
  return isRecord(read) && Object.keys(read).length === 1 ? read['k'] : undefined;
};

/** Whether a text written bare in the file is a date to a reader that knows YAML's dates, as Astro's does. */
export function readsAsDate(written: string): boolean {
  return valueOf(readAs(`k: ${written}`, '1.1'), false) instanceof Date;
}

/** Whether `text`, written with no quotes, is read as itself, or as a date where a date is meant. */
function bare(text: string, flow: boolean, date: boolean): boolean {
  if (text === '' || text !== text.trim() || /[\n\t]/.test(text) || CONTROL.test(text))
    return false;
  const probe = flow ? `[${text}]` : `k: ${text}`;
  if (valueOf(readAs(probe, '1.2'), flow) !== text) return false;
  const legacy = valueOf(readAs(probe, '1.1'), flow);
  return legacy === text || (date && legacy instanceof Date);
}

/** In double quotes: JSON's escapes, which are YAML's, and those YAML needs besides. */
const quoted = (text: string) =>
  JSON.stringify(text).replace(
    /[\u007f-\u009f\u2028\u2029\uFEFF\ufffe\uffff]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );

/** As a `|` or `>` block, its lines after the first set in by `indent`; nothing where YAML writes the text another way. */
function block(
  text: string,
  type: 'BLOCK_LITERAL' | 'BLOCK_FOLDED',
  indent: string,
  eol: string,
): string | undefined {
  if (CONTROL.test(text)) return undefined;
  const node = new Scalar(text);
  node.type = type;
  const document = new Document({});
  document.set('k', node);
  const out = document.toString({ indent: 2, lineWidth: 100 });
  if (!/^k: [|>]/.test(out)) return undefined;
  return out
    .slice('k: '.length)
    .replace(/\n$/, '')
    .split('\n')
    .map((line, at) => (at === 0 || line === '' ? line : indent + line))
    .join(eol);
}

export interface Where {
  /** Inside brackets or braces. */
  readonly flow: boolean;
  /** A date is meant, so that a bare one is right. */
  readonly date: boolean;
  /** What the lines of a block are set in by. */
  readonly indent: string;
}

export function scalarText(value: unknown, style: Style, where: Where, layout: Layout): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') {
    if (Number.isFinite(value)) return Object.is(value, -0) ? '-0' : String(value);
    return Number.isNaN(value) ? '.nan' : value > 0 ? '.inf' : '-.inf';
  }
  const text = String(value);
  const blockStyle = style === 'BLOCK_LITERAL' || style === 'BLOCK_FOLDED';
  const inQuotes = style === 'QUOTE_DOUBLE' || style === 'QUOTE_SINGLE';
  if (!where.flow && layout.blocks && (blockStyle || (text.includes('\n') && !inQuotes))) {
    const written = block(
      text,
      style === 'BLOCK_FOLDED' ? 'BLOCK_FOLDED' : 'BLOCK_LITERAL',
      where.indent,
      layout.eol,
    );
    if (written !== undefined) return written;
  }
  if (style === 'QUOTE_SINGLE' && !text.includes('\n') && !CONTROL.test(text)) {
    return `'${text.replaceAll("'", "''")}'`;
  }
  if (!inQuotes && bare(text, where.flow, where.date)) return text;
  return quoted(text);
}

/** A key may begin a line, where three dashes or pluses would close the frontmatter. */
export const keyText = (key: string) =>
  bare(key, false, false) && !/^(?:---|\+\+\+)/.test(key) ? key : quoted(key);

export const fieldNamed = (fields: readonly Field[] | undefined, name: string) =>
  fields?.find((field) => field.name === name);

const fieldsOf = (field: Field | undefined) =>
  field?.type === 'object' ? field.fields : undefined;

const isEmpty = (value: unknown) =>
  (Array.isArray(value) && value.length === 0) ||
  (isRecord(value) && Object.keys(value).length === 0);

/** In brackets or braces, on one line. */
export function flowText(
  value: unknown,
  field: Field | undefined,
  style: Style,
  layout: Layout,
): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => flowText(item, undefined, style, layout)).join(', ')}]`;
  }
  if (isRecord(value)) {
    const pairs = Object.entries(value).map(
      ([key, item]) =>
        `${keyText(key)}: ${flowText(item, fieldNamed(fieldsOf(field), key), undefined, layout)}`,
    );
    return pairs.length === 0 ? '{}' : `{ ${pairs.join(', ')} }`;
  }
  return scalarText(value, style, { flow: true, date: field?.type === 'date', indent: '' }, layout);
}

/** What follows `key:`, whose key stands at `indent`: a value on the same line, or a list or mapping on the lines after it. */
export function afterColon(
  value: unknown,
  field: Field | undefined,
  indent: string,
  style: Style,
  layout: Layout,
): string {
  if (Array.isArray(value)) {
    if (value.length === 0 || layout.bracketLists)
      return ` ${flowText(value, field, style, layout)}`;
    return layout.eol + listText(value, indent + ' '.repeat(layout.listIndent), style, layout);
  }
  if (isRecord(value)) {
    if (isEmpty(value)) return ' {}';
    return layout.eol + mappingText(value, fieldsOf(field), `${indent}  `, layout);
  }
  const where = { flow: false, date: field?.type === 'date', indent };
  return ` ${scalarText(value, style, where, layout)}`;
}

/** What follows `-`, whose item's own lines stand at `indent`. */
export function afterDash(
  value: unknown,
  field: Field | undefined,
  indent: string,
  style: Style,
  layout: Layout,
): string {
  if (isEmpty(value)) return ` ${flowText(value, field, style, layout)}`;
  if (Array.isArray(value))
    return ` ${listText(value, indent, style, layout).slice(indent.length)}`;
  if (isRecord(value)) {
    return ` ${mappingText(value, fieldsOf(field), indent, layout).slice(indent.length)}`;
  }
  return ` ${scalarText(value, style, { flow: false, date: false, indent }, layout)}`;
}

/** A block list, each line at `indent` or further in; no line break after the last. */
function listText(items: readonly unknown[], indent: string, style: Style, layout: Layout): string {
  return items
    .map((item) => `${indent}-${afterDash(item, undefined, `${indent}  `, style, layout)}`)
    .join(layout.eol);
}

function mappingText(
  value: Record<string, unknown>,
  fields: readonly Field[] | undefined,
  indent: string,
  layout: Layout,
): string {
  return Object.entries(value)
    .map(
      ([key, item]) =>
        `${indent}${keyText(key)}:${afterColon(item, fieldNamed(fields, key), indent, undefined, layout)}`,
    )
    .join(layout.eol);
}
