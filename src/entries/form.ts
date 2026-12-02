import type { Field } from '../site/schema';
import type { FieldProblem } from './validate';

/**
 * **The field form's two pure halves** (DESIGN.md §6.2, §7.2): what each control starts with, and what the form gives back when it saves.
 *
 * A control holds its value in the shape of its own box — every box holds text, so a number's box holds what is typed — and starts where
 * the file has the value. A save gives back **only what the person changed**: a field whose control still holds what it was given is not
 * named at all, so its lines in the file are not touched (6.2); a control emptied names the field with `undefined`, which removes it; and
 * a date given back differently from how the file has it is given back in ISO form, which the file layer writes in the file's own form
 * (§7.2). Fields the model does not name, and fields marked `hidden`, have no control and are never named — they survive a save. Pure,
 * and run in the browser as on the server, so the form can hold the same values the validator judges.
 */
export type FormValues = Record<string, unknown>;

/** What the controls of a set of fields hold: by field name, each control in the shape of its own box. */
export interface Controls {
  readonly [name: string]: Control;
}

/** One control's value. Every box holds text; a list holds its items as text; a group holds its controls. */
export type Control = string | boolean | readonly string[] | Controls;

/** Whether a value looks like controls: an object, not an array. */
const isControls = (value: unknown): value is Controls =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Where a path of problems stands: `['seo', 'title']` is `'seo/title'`. */
export const problemKey = (path: readonly (string | number)[]): string =>
  path.map(String).join('/');

/** Problems from the validator, by path, the first saying what is wrong there. */
export function problemsByPath(problems: readonly FieldProblem[]): Record<string, string> {
  const by: Record<string, string> = {};
  for (const problem of problems) {
    const key = problemKey(problem.path);
    by[key] ??= problem.message;
  }
  return by;
}

/** A field the form shows: every type takes `hidden`, which keeps it in the file and off the page (6.2). */
export const shown = (field: Field): boolean => field.hidden !== true;

/** The fields the form shows, in the model's order. */
export const shownFields = (fields: readonly Field[]): Field[] => fields.filter(shown);

/**
 * The values no control shows — hidden fields and keys the model does not name — exactly as they were. A shown field emptied is left out
 * of what a save gives back, so it must not come back from here.
 */
function unshown(fields: readonly Field[], values: Record<string, unknown>): FormValues {
  const names = new Set(shownFields(fields).map((one) => one.name));
  const kept: FormValues = {};
  for (const [key, value] of Object.entries(values)) if (!names.has(key)) kept[key] = value;
  return kept;
}

const object = (value: unknown): value is FormValues =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A date as the day, or the day and the minutes, which is what a date's controls hold; words a control cannot show, it does not. */
function dateControl(value: unknown, time: boolean | undefined): string {
  if (typeof value !== 'string') return '';
  const found = /^(\d{4}-\d{2}-\d{2})(?:[Tt ]([02]\d:[0-5]\d))?/.exec(value);
  if (!found) return '';
  if (!time) return found[1] as string;
  return `${found[1]}T${found[2] ?? '00:00'}`;
}

/** What one control starts with, which is where the file has the value. */
function initialControl(field: Field, value: unknown): Control {
  switch (field.type) {
    case 'text':
      return typeof value === 'string' ? value : '';
    case 'number':
      return typeof value === 'number' ? String(value) : '';
    case 'boolean':
      return typeof value === 'boolean' ? value : false;
    case 'date':
      return dateControl(value, field.time);
    case 'select': {
      if (!field.multiple) return typeof value === 'string' ? value : '';
      // Chosen ones, in the model's order: what is chosen but no choice, the form cannot show, and the file keeps while nothing touches it.
      const chosen = new Set(
        Array.isArray(value) ? value.filter((one) => typeof one === 'string') : [],
      );
      return field.options.filter((one) => chosen.has(one));
    }
    case 'list':
      return Array.isArray(value)
        ? value.map((one) => (typeof one === 'string' ? one : String(one)))
        : [];
    case 'image':
    case 'reference':
      return typeof value === 'string' ? value : '';
    case 'object': {
      const at: FormValues = object(value) ? value : {};
      const some: Record<string, Control> = {};
      for (const one of shownFields(field.fields))
        some[one.name] = initialControl(one, at[one.name]);
      return some as Controls;
    }
  }
}

/** What every control of a collection's fields starts with, shown ones only. */
export function initialControls(fields: readonly Field[], values: FormValues): Controls {
  const some: Record<string, Control> = {};
  for (const field of shownFields(fields)) {
    some[field.name] = initialControl(field, values[field.name]);
  }
  return some as Controls;
}

/**
 * A control's value as the file would hold it: `undefined` for a control emptied, which leaves the field out (6.3) or removes it (6.2).
 * `was` is where the file has the value, which a group needs to keep what its controls do not show.
 */
function controlValue(field: Field, control: Control, was: unknown): unknown {
  switch (field.type) {
    case 'text':
    case 'image':
    case 'reference':
      return control === '' ? undefined : (control as string);
    case 'number':
      // What a number's box cannot be, it says as it is, and the validator is the one to refuse it.
      return control === ''
        ? undefined
        : Number.isFinite(Number(control))
          ? Number(control)
          : (control as string);
    case 'boolean':
      return control === true;
    case 'date':
      return control === '' ? undefined : (control as string);
    case 'select':
      if (!field.multiple) return control === '' ? undefined : (control as string);
      return (control as readonly string[]).length === 0
        ? undefined
        : [...(control as readonly string[])];
    case 'list': {
      const items = control as readonly string[];
      if (items.length === 0) return undefined;
      return field.of !== 'number'
        ? [...items]
        : items.map((one) => (Number.isFinite(Number(one)) ? Number(one) : one));
    }
    case 'object': {
      // The group's whole value: what was in it and no control shows included, so hidden and unmodelled keys survive.
      const base: FormValues = object(was) ? was : {};
      const result: FormValues = unshown(field.fields, base);
      for (const one of shownFields(field.fields)) {
        const inner = controlValue(
          one,
          (control as Controls)[one.name] ?? initialControl(one, base[one.name]),
          base[one.name],
        );
        if (inner !== undefined) result[one.name] = inner;
      }
      return Object.keys(result).length === 0 ? undefined : result;
    }
  }
}

/**
 * What the file would hold if these controls are saved over those values: every shown field as its control has it now, and every other
 * value exactly as it was. What the validator judges, so the form shows beside each field what 6.3 says of it.
 */
export function currentValues(
  fields: readonly Field[],
  values: FormValues,
  controls: Controls,
): FormValues {
  const result: FormValues = unshown(fields, values);
  for (const field of shownFields(fields)) {
    const one = controlValue(
      field,
      controls[field.name] ?? initialControl(field, values[field.name]),
      values[field.name],
    );
    if (one !== undefined) result[field.name] = one;
  }
  return result;
}

/**
 * What a save gives back for `writeEntry` (6.2): the fields whose control has changed from what it was given, each with its whole new
 * value, `undefined` removing the field. A group changed in part gives back its whole new value, what was in it and no control shows
 * included.
 */
export function editsOf(
  fields: readonly Field[],
  values: FormValues,
  controls: Controls,
): Record<string, unknown | undefined> {
  const edits: Record<string, unknown | undefined> = {};
  for (const field of shownFields(fields)) {
    const start = initialControl(field, values[field.name]);
    const now = controls[field.name] ?? start;
    if (sameControl(start, now)) continue;
    if (field.type === 'object') {
      // A group is named only where something in it changed, and then with its whole value, unmodelled keys included.
      const rawInner = values[field.name];
      const isInner = object(rawInner);
      const innerValues: FormValues = isInner ? rawInner : {};
      const innerControls: Controls = isControls(now) ? now : {};
      const inside = editsOf(field.fields, innerValues, innerControls);
      if (Object.keys(inside).length === 0) continue;
      // What was in it, then each change over it: an emptied one removed, everything else as it was.
      const whole: FormValues = Object.fromEntries(
        Object.entries({ ...innerValues, ...inside }).filter(([, one]) => one !== undefined),
      );
      edits[field.name] = Object.keys(whole).length === 0 ? undefined : whole;
      continue;
    }
    // A control emptied names the field with `undefined`, which is how `writeEntry` removes it.
    edits[field.name] = controlValue(field, now, values[field.name]);
  }
  return edits;
}

/** Whether a control still holds what it was given. */
export function sameControl(one: Control, other: Control): boolean {
  if (typeof one === 'boolean' || typeof other === 'boolean') return one === other;
  if (Array.isArray(one) || Array.isArray(other)) {
    return (
      Array.isArray(one) &&
      Array.isArray(other) &&
      one.length === other.length &&
      one.every((each, at) => each === other[at])
    );
  }
  if (isControls(one) && isControls(other)) {
    const names = new Set([...Object.keys(one), ...Object.keys(other)]);
    return [...names].every((name) =>
      sameControl(one[name] ?? ('' as Control), other[name] ?? ('' as Control)),
    );
  }
  return one === other;
}
