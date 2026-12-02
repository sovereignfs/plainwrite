import { labelFor } from '../site/draft';
import type { Field } from '../site/schema';
import { instantOf } from './dates';
import { isRecord } from './values';

/**
 * **A draft's fields held to its collection's** (DESIGN.md §6.2), for the form as a person types and again before a publish, so that what is
 * published is what the site's build takes. It runs in the browser and on the server and answers the same in both: it reads nothing but what
 * it is given, which is what a draft stores (JSON), and nothing of the time zone, the language or the engine. Pure.
 *
 * A value is **missing** where there is none or it is `null`. An empty text and an empty list are values, as a site's schema has them, so a
 * form that means "no value" by an empty control leaves the field out. Fields the model does not name are not looked at: they are kept as
 * they are.
 */
export interface FieldProblem {
  /** The field's name, and under it the names and places of what in it is at fault: `['seo', 'title']`, `['tags', 1]`. */
  readonly path: readonly (string | number)[];
  /** In words for the person, which name the field and hold nothing of its value. */
  readonly message: string;
}

export interface ValidationContext {
  /**
   * The ids of the entries of each collection that a `reference` names, by the collection's name. A collection left out is one whose entries
   * were not read: a reference to it is a problem, since nothing else would catch a wrong one.
   */
  readonly ids: Readonly<Record<string, readonly string[]>>;
}

/** So many choices are said in a message; of more, only that there are choices. */
const CHOICES_SAID = 10;
/** A web address, a `data:` address or a drive, none of them a path from the entry's file. */
const ADDRESS = /^[A-Za-z][A-Za-z0-9+.-]*:/;

/** Where a value stands, and what it is called there. */
interface At {
  readonly path: readonly (string | number)[];
  readonly called: string;
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const own = <T>(record: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

function oneOf(options: readonly string[]): string {
  return options.length > CHOICES_SAID
    ? 'one of its choices'
    : `one of its choices: ${options.join(', ')}`;
}

/** What is wrong with one value of a list or a choice of several, if anything. */
function itemProblem(
  value: unknown,
  of: 'text' | 'number' | 'select',
  options: readonly string[],
): string | undefined {
  if (of === 'text') return typeof value === 'string' ? undefined : 'text';
  if (of === 'number') return isNumber(value) ? undefined : 'a number';
  return typeof value === 'string' && options.includes(value) ? undefined : oneOf(options);
}

function check(field: Field, value: unknown, at: At, context: ValidationContext): FieldProblem[] {
  const wrong = (message: string): FieldProblem[] => [
    { path: at.path, message: `${at.called} ${message}` },
  ];
  const shouldBe = (what: string) => wrong(`should be ${what}.`);
  const items = (of: 'text' | 'number' | 'select', options: readonly string[], list: unknown[]) =>
    list.flatMap((item, place) => {
      const what = itemProblem(item, of, options);
      return what === undefined
        ? []
        : [
            {
              path: [...at.path, place],
              message: `${at.called}, item ${place + 1}, should be ${what}.`,
            },
          ];
    });

  if (value === undefined || value === null) return field.required ? wrong('is required.') : [];

  switch (field.type) {
    case 'text':
      return typeof value === 'string' ? [] : shouldBe('text');
    case 'number':
      if (!isNumber(value)) return shouldBe('a number');
      if (field.min !== undefined && value < field.min) return shouldBe(`${field.min} or more`);
      if (field.max !== undefined && value > field.max) return shouldBe(`${field.max} or less`);
      return [];
    case 'boolean':
      return typeof value === 'boolean' ? [] : shouldBe('true or false');
    case 'date':
      // ISO, or in words as a file may already have it. Never the engine's own reading of a text, which differs between engines.
      return typeof value === 'string' && instantOf(value) !== undefined
        ? []
        : shouldBe('a date, such as 2026-01-31');
    case 'select':
      if (field.multiple) {
        return Array.isArray(value)
          ? items('select', field.options, value)
          : shouldBe('a list of choices');
      }
      return typeof value === 'string' && field.options.includes(value)
        ? []
        : shouldBe(oneOf(field.options));
    case 'list':
      return Array.isArray(value)
        ? items(field.of, field.options ?? [], value)
        : shouldBe('a list');
    case 'image':
      // Astro's `image()` takes only a path from the entry's file: any other fails the site's build.
      return typeof value === 'string' &&
        value !== '' &&
        !/^[/\\]/.test(value) &&
        !ADDRESS.test(value)
        ? []
        : wrong(
            'should be a path from the entry’s file, such as ./photo.jpg, not a web address or a path from the site’s root.',
          );
    case 'reference': {
      const ids = own(context.ids, field.collection);
      if (!ids) {
        return wrong(`could not be checked: the entries of “${field.collection}” were not read.`);
      }
      return typeof value === 'string' && ids.includes(value)
        ? []
        : wrong(`should name an entry of “${field.collection}”.`);
    }
    case 'object':
      return isRecord(value)
        ? checkAll(field.fields, value, at, context)
        : shouldBe('a group of fields');
  }
}

function checkAll(
  fields: readonly Field[],
  values: Readonly<Record<string, unknown>>,
  within: At | undefined,
  context: ValidationContext,
): FieldProblem[] {
  return fields.flatMap((field) => {
    const label = field.label ?? labelFor(field.name);
    const at: At = {
      path: [...(within?.path ?? []), field.name],
      called: within ? `${within.called}: ${label}` : label,
    };
    return check(field, own(values, field.name), at, context);
  });
}

/** Every problem of the values with a collection's fields, in the fields' order; none where all hold. */
export function validateFields(
  fields: readonly Field[],
  values: Readonly<Record<string, unknown>>,
  context: ValidationContext,
): FieldProblem[] {
  return checkAll(fields, values, undefined, context);
}
