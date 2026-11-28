import { folderPath } from '../provider/names';
import { type Collection, type Field, type Site, siteSchema, VERSION } from './schema';

/**
 * Reads `plainwrite.json` (DESIGN.md §6.1). A file that does not hold to the format is refused with every reason found, each naming the
 * place in the file and saying why, so that its owner can mend it. Pure.
 */
export interface Problem {
  /** Where in the file, such as `collections[0].fields[2].type`; empty for the file as a whole. */
  readonly path: string;
  readonly message: string;
}

export type Loaded =
  | { readonly ok: true; readonly site: Site }
  | { readonly ok: false; readonly problems: readonly Problem[] };

export const SITE_FILE = 'plainwrite.json';
/** Far above any model written by hand. */
export const LARGEST_SITE_FILE = 256 * 1024;
const MOST_PROBLEMS = 50;
/** So deep may fields hold fields. */
const DEEPEST = 8;

export function siteFilePath(path: readonly PropertyKey[]): string {
  return path.reduce<string>(
    (out, part) =>
      typeof part === 'number' ? `${out}[${part}]` : out ? `${out}.${String(part)}` : String(part),
    '',
  );
}

const refused = (problems: readonly Problem[]): Loaded => ({
  ok: false,
  problems: problems.slice(0, MOST_PROBLEMS),
});
const whole = (message: string) => refused([{ path: '', message }]);

export function loadSite(text: string): Loaded {
  if (text.length > LARGEST_SITE_FILE)
    return whole('The file is larger than a site’s model can be.');
  let raw: unknown;
  try {
    // A byte order mark is no part of the JSON.
    raw = JSON.parse(text.replace(/^\uFEFF/, '')) as unknown;
  } catch (error) {
    const said = error instanceof Error ? error.message : '';
    const at = /line (\d+) column (\d+)/.exec(said);
    return whole(
      `The file is not JSON${at ? `: something is wrong at line ${at[1]}, column ${at[2]}` : ''}.`,
    );
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return whole('The file holds one object, with "version", "engine" and "collections".');
  }
  // First, so that a newer file is told as that and not as a list of what this version does not know.
  const { version } = raw as { version?: unknown };
  if (typeof version === 'number' && version > VERSION) {
    return refused([
      {
        path: 'version',
        message: `This file is version ${version}, and this Plainwrite reads version ${VERSION}. A newer Plainwrite wrote it.`,
      },
    ]);
  }
  if (deeper(raw, DEEPEST * 3)) return whole('The file nests too deeply to be a site’s model.');
  const parsed = siteSchema.safeParse(raw);
  if (!parsed.success) {
    return refused(
      parsed.error.issues.map((issue) => ({
        path: siteFilePath(issue.path),
        message: words(issue),
      })),
    );
  }
  const problems = check(parsed.data);
  return problems.length > 0 ? refused(problems) : { ok: true, site: parsed.data };
}

function deeper(value: unknown, left: number): boolean {
  if (typeof value !== 'object' || value === null) return false;
  return left === 0 || Object.values(value).some((each) => deeper(each, left - 1));
}

interface Issue {
  readonly code?: string;
  readonly message: string;
  readonly keys?: readonly string[];
  readonly expected?: unknown;
  readonly values?: readonly unknown[];
  readonly input?: unknown;
  readonly path: readonly PropertyKey[];
}

/** What the schema found, in words for the person who wrote the file. */
function words(issue: Issue): string {
  const last = issue.path.at(-1);
  if (issue.code === 'unrecognized_keys') {
    return `not part of the format: ${(issue.keys ?? []).map((key) => `"${key}"`).join(', ')}`;
  }
  if (issue.code === 'invalid_union' && last === 'type') {
    return 'a field’s type is one of text, number, boolean, date, select, list, image, reference and object';
  }
  if (issue.code === 'invalid_value') {
    return `one of ${(issue.values ?? []).map((value) => JSON.stringify(value)).join(', ')}`;
  }
  if (issue.code === 'invalid_type') {
    const expected = String(issue.expected);
    return /received undefined$/.test(issue.message)
      ? `is missing: ${expected === 'object' ? 'an object' : `a ${expected}`} is needed here`
      : `should be ${expected === 'array' ? 'a list' : expected === 'object' ? 'an object' : `a ${expected}`}`;
  }
  return issue.message;
}

/** What a schema cannot say: names that must be one of a kind, and names that must point at something. */
function check(site: Site): Problem[] {
  const problems: Problem[] = [];
  const names = new Set(site.collections.map((collection) => collection.name));
  const seen = new Set<string>();
  site.collections.forEach((collection, index) => {
    const at = `collections[${index}]`;
    if (seen.has(collection.name)) {
      problems.push({
        path: `${at}.name`,
        message: `two collections are named "${collection.name}"`,
      });
    }
    seen.add(collection.name);
    problems.push(...checkFields(collection.fields, `${at}.fields`, names));
    problems.push(...checkViews(collection, at));
  });
  return problems;
}

function checkViews(collection: Collection, at: string): Problem[] {
  const problems: Problem[] = [];
  const fields = new Set(collection.fields.map((field) => field.name));
  collection.summary?.forEach((name, index) => {
    if (!fields.has(name)) {
      problems.push({
        path: `${at}.summary[${index}]`,
        message: `"${name}" is not one of the collection’s fields`,
      });
    }
  });
  if (collection.sort && !fields.has(collection.sort.field)) {
    problems.push({
      path: `${at}.sort.field`,
      message: `"${collection.sort.field}" is not one of the collection’s fields`,
    });
  }
  const template = collection.create?.filename;
  if (template !== undefined) {
    const known = new Set(['slug', 'yyyy', 'mm', 'dd', ...fields]);
    const unknown = [...template.matchAll(/\{([^{}]*)\}/g)]
      .map((match) => match[1] ?? '')
      .filter((part) => !known.has(part));
    if (unknown.length > 0) {
      problems.push({
        path: `${at}.create.filename`,
        message: `{${unknown[0]}} is not {slug}, {yyyy}, {mm}, {dd} or one of the collection’s fields`,
      });
    } else if (
      folderPath(template) !== template ||
      /[{}]/.test(template.replace(/\{[^{}]*\}/g, ''))
    ) {
      problems.push({
        path: `${at}.create.filename`,
        message: 'a file name under the collection’s folder, such as "{slug}" or "{yyyy}/{slug}"',
      });
    }
  }
  return problems;
}

function checkFields(fields: readonly Field[], at: string, collections: Set<string>): Problem[] {
  const problems: Problem[] = [];
  const seen = new Set<string>();
  fields.forEach((field, index) => {
    const here = `${at}[${index}]`;
    if (seen.has(field.name)) {
      problems.push({ path: `${here}.name`, message: `two fields here are named "${field.name}"` });
    }
    seen.add(field.name);
    if (field.type === 'reference' && !collections.has(field.collection)) {
      problems.push({
        path: `${here}.collection`,
        message: `there is no collection named "${field.collection}"`,
      });
    }
    if (field.type === 'number' && (field.min ?? -Infinity) > (field.max ?? Infinity)) {
      problems.push({ path: `${here}.min`, message: '"min" is greater than "max"' });
    }
    if (field.type === 'select' || (field.type === 'list' && field.of === 'select')) {
      problems.push(...checkChoices(field, here));
    }
    if (field.type === 'list' && field.of !== 'select' && field.options !== undefined) {
      problems.push({ path: `${here}.options`, message: 'only a list of "select" has choices' });
    }
    if (field.type === 'object') {
      problems.push(...checkFields(field.fields, `${here}.fields`, collections));
    }
  });
  return problems;
}

function checkChoices(field: Extract<Field, { type: 'select' | 'list' }>, at: string): Problem[] {
  const choices = field.options;
  if (!choices) return [{ path: `${at}.options`, message: 'a list of choices is needed here' }];
  if (new Set(choices).size !== choices.length) {
    return [{ path: `${at}.options`, message: 'a choice is listed twice' }];
  }
  if (field.default === undefined) return [];
  const defaults = Array.isArray(field.default) ? field.default : [field.default];
  return defaults.every((value) => choices.includes(String(value)))
    ? []
    : [{ path: `${at}.default`, message: 'the default is not one of the choices' }];
}
