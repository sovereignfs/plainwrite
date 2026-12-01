import { mergeText, resolveMerge, type MergeChoice, type TextMerge } from '@sovereignfs/ui/text';
import { same } from '../entries/values';

/**
 * **Comparing a draft with a file that changed since it began** (DESIGN.md §10.2): the file's fields and body when the draft began (`base`),
 * as the draft has them (`draft`), and as the branch has them now (`theirs`). Fields are compared one by one, the body as a three-way merge
 * of text, so that what only one side changed is taken and only what both changed, differently, is for the person to choose. Pure: no
 * file, no network, and nothing here writes; resolving gives the values a draft is moved onto, and nothing is written until all are.
 */
export interface Values {
  readonly fields: Readonly<Record<string, unknown>>;
  readonly body: string;
}

/**
 * - `draft`: only the draft changed it; taken;
 * - `theirs`: only the file changed it; taken;
 * - `conflict`: both changed it, differently; the person chooses.
 *
 * A field nobody changed, and one both changed alike, is not a row: it is as it is.
 */
export type FieldState = 'draft' | 'theirs' | 'conflict';

export interface FieldRow {
  readonly name: string;
  readonly state: FieldState;
  /** A value is `undefined` where the field is not there. */
  readonly base: unknown;
  readonly draft: unknown;
  readonly theirs: unknown;
}

/**
 * The body: `unchanged` or `same` need nothing; `draft` or `theirs` is taken whole; `merged` is a merge whose every change was clean, applied;
 * `conflict` has stretches that both sides changed, shown for the person to choose or edit.
 */
export type BodyState = 'unchanged' | 'same' | 'draft' | 'theirs' | 'merged' | 'conflict';

export interface Comparison {
  readonly fields: readonly FieldRow[];
  readonly body: {
    readonly state: BodyState;
    /** The merge, for `merged` and `conflict`. */
    readonly merge?: TextMerge;
    /** The three texts, for the screen. */
    readonly base: string;
    readonly draft: string;
    readonly theirs: string;
  };
}

function bodyOf(base: string, draft: string, theirs: string): Comparison['body'] {
  const texts = { base, draft, theirs };
  if (draft === theirs) return { state: draft === base ? 'unchanged' : 'same', ...texts };
  if (draft === base) return { state: 'theirs', ...texts };
  if (theirs === base) return { state: 'draft', ...texts };
  const merge = mergeText(base, draft, theirs);
  return { state: merge.conflicts === 0 ? 'merged' : 'conflict', merge, ...texts };
}

export function compare(base: Values, draft: Values, theirs: Values): Comparison {
  const names = [
    ...new Set([
      ...Object.keys(base.fields),
      ...Object.keys(draft.fields),
      ...Object.keys(theirs.fields),
    ]),
  ];
  const rows: FieldRow[] = [];
  for (const name of names) {
    const [b, d, t] = [base.fields[name], draft.fields[name], theirs.fields[name]];
    if (same(d, t)) continue;
    const state: FieldState = same(d, b) ? 'theirs' : same(t, b) ? 'draft' : 'conflict';
    rows.push({ name, state, base: b, draft: d, theirs: t });
  }
  return { fields: rows, body: bodyOf(base.body, draft.body, theirs.body) };
}

/** How a person settles a field: one side, or a value of their own. */
export type FieldChoice = 'draft' | 'theirs' | { readonly value: unknown };

export interface Choices {
  /** By field name; a field not named is settled as its state says, and a conflict is open. */
  readonly fields?: Readonly<Record<string, FieldChoice>>;
  /** For each stretch both sides changed, in order (`MergeView`'s own), or the whole body as the person wrote it. */
  readonly body?: readonly (MergeChoice | undefined)[] | { readonly text: string };
}

export interface Resolution {
  /** The values the draft is moved onto, or nothing while something is open. */
  readonly values: Values | null;
  /** The fields still open, by name. */
  readonly openFields: readonly string[];
  /** The stretches of the body still open. */
  readonly openBody: number;
}

/**
 * The values once the person has chosen: the file's own fields with each the draft changed put over them, each conflict as chosen, and
 * the body as the merge or the choice makes it. Open where a conflict has no choice, and then there are no values: nothing is written
 * for a half-resolved draft.
 */
export function resolve(comparison: Comparison, theirs: Values, choices: Choices = {}): Resolution {
  const merged = new Map<string, unknown>(Object.entries(theirs.fields));
  const openFields: string[] = [];
  for (const row of comparison.fields) {
    const chosen = choices.fields?.[row.name];
    let value: unknown;
    if (chosen === undefined) {
      if (row.state === 'conflict') {
        openFields.push(row.name);
        continue;
      }
      value = row.state === 'draft' ? row.draft : row.theirs;
    } else if (chosen === 'draft') value = row.draft;
    else if (chosen === 'theirs') value = row.theirs;
    else value = chosen.value;
    if (value === undefined) merged.delete(row.name);
    else merged.set(row.name, value);
  }

  const { body } = comparison;
  let text: string | null;
  let openBody = 0;
  if (choices.body && 'text' in choices.body) text = choices.body.text;
  else if (body.state === 'draft' || body.state === 'same' || body.state === 'unchanged') {
    text = body.draft;
  } else if (body.state === 'theirs') text = body.theirs;
  else {
    const merged = resolveMerge(
      body.merge as TextMerge,
      choices.body && !('text' in choices.body) ? choices.body : [],
    );
    text = merged.text;
    openBody = merged.open;
  }
  if (openFields.length > 0 || text === null) {
    return { values: null, openFields, openBody };
  }
  return { values: { fields: Object.fromEntries(merged), body: text }, openFields, openBody };
}
