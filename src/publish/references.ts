import type { Field } from '../site/schema';

/**
 * **The references a draft makes to files** (DESIGN.md §9): in an `image` field, and in a body as Markdown's `](…)`, an attribute's
 * `src="…"` or `href="…"`, and an MDX import's `from "…"`. Found and written over by their place in the text, so that what is not a
 * reference keeps its bytes. Nothing here reads a file or parses MDX beyond looking for these places. Pure.
 */
export interface Found {
  readonly reference: string;
  /** Where its characters are in the text: `text.slice(start, end)` is the reference, without the quotes or angle brackets round it. */
  readonly start: number;
  readonly end: number;
}

/** A Markdown link or image's target: `](x)`, `](<x y>)`, `](x "title")`. */
const MARKDOWN = /\]\(\s*(?:<([^<>\n]*)>|([^()\s<>]+))/gu;
/** An attribute of an HTML or JSX element. */
const ATTRIBUTE = /\b(?:src|href|poster)\s*=\s*(?:"([^"\n]*)"|'([^'\n]*)')/giu;
/** An import's source: `from "x"` and `import "x"`. */
const IMPORT = /\b(?:from|import)\s*(?:"([^"\n]*)"|'([^'\n]*)')/gu;

export function findReferences(text: string): readonly Found[] {
  const found: Found[] = [];
  for (const pattern of [MARKDOWN, ATTRIBUTE, IMPORT]) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const group = [1, 2].find((n) => match[n] !== undefined) as number;
      const reference = match[group] as string;
      // The group's own place in the match: the last occurrence of it, since a quote or bracket comes before it only once.
      const start = (match.index ?? 0) + match[0].lastIndexOf(reference);
      found.push({ reference, start, end: start + reference.length });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/** The text with each reference `change` gives another for written over, and every other byte as it was. */
export function rewriteReferences(
  text: string,
  change: (reference: string) => string | undefined,
): string {
  let out = text;
  for (const { reference, start, end } of [...findReferences(text)].reverse()) {
    const next = change(reference);
    if (next !== undefined && next !== reference) out = out.slice(0, start) + next + out.slice(end);
  }
  return out;
}

type Values = Readonly<Record<string, unknown>>;

/** The paths held by `image` fields, with the field each is in, as `['seo', 'cover']` names it. */
export function imagesIn(
  fields: readonly Field[],
  values: Values,
  at: readonly string[] = [],
): readonly { readonly path: readonly string[]; readonly reference: string }[] {
  const images: { path: readonly string[]; reference: string }[] = [];
  for (const field of fields) {
    const value = values[field.name];
    if (field.type === 'image' && typeof value === 'string' && value !== '') {
      images.push({ path: [...at, field.name], reference: value });
    } else if (
      field.type === 'object' &&
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value)
    ) {
      images.push(...imagesIn(field.fields, value as Values, [...at, field.name]));
    }
  }
  return images;
}

/** The values with each `image` field's path given by `change`, as a new object; the rest are as they were. */
export function rewriteImages(
  fields: readonly Field[],
  values: Values,
  change: (reference: string) => string | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...values };
  for (const field of fields) {
    const value = values[field.name];
    if (field.type === 'image' && typeof value === 'string') {
      out[field.name] = change(value) ?? value;
    } else if (
      field.type === 'object' &&
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value)
    ) {
      out[field.name] = rewriteImages(field.fields, value as Values, change);
    }
  }
  return out;
}
