import { parse } from '@babel/parser';
import { folderPath } from '../provider/names';
import type { Field } from '../site/schema';
import {
  bare,
  child,
  children,
  keyOf,
  lineOf,
  type Literal,
  literalOf,
  nameOf,
  type Node,
  textOf,
} from './syntax';

/**
 * Collections and fields from Astro's content config, **read and never run** (DESIGN.md §6.4): the file is parsed into a syntax tree and
 * walked for the shapes Astro's guide uses. Nothing of it is evaluated, required or imported. What cannot be seen in the text is reported
 * with its line and left out, never guessed. Pure.
 */
export interface Note {
  readonly line: number;
  readonly collection?: string | undefined;
  readonly field?: string | undefined;
  readonly message: string;
}

export interface DraftCollection {
  readonly name: string;
  /** Nothing where the loader does not say it in the text. */
  readonly folder: string | undefined;
  readonly pattern: string | string[] | undefined;
  readonly fields: Field[];
}

export interface AstroDraft {
  readonly collections: DraftCollection[];
  readonly notes: Note[];
}

/** Where Astro looks for the file; only these are read (DESIGN.md §6.4). */
export const CONTENT_CONFIG_PATHS = [
  'src/content.config.ts',
  'src/content.config.js',
  'src/content.config.mjs',
  'src/content.config.mts',
] as const;

export const LARGEST_CONFIG = 256 * 1024;
/** So far into the tree is anything followed, and so many expressions in all: a file made to be followed forever is not. */
const DEEPEST = 40;
const MOST_STEPS = 20_000;

const NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const DECLARE = 'Declare it in plainwrite.json.';

const STARLIGHT_PATTERN = '**/[^_]*.{markdown,mdown,mkdn,mkd,mdwn,md,mdx}';
/** The fields of Starlight's schema that people write (research 0001 §2); the rest of an entry is left as it is. */
const starlightFields = (): Field[] => [
  { name: 'title', type: 'text', required: true },
  { name: 'description', type: 'text' },
  { name: 'draft', type: 'boolean', default: false },
  {
    name: 'sidebar',
    type: 'object',
    fields: [
      { name: 'label', type: 'text' },
      { name: 'order', type: 'number' },
      { name: 'hidden', type: 'boolean' },
    ],
  },
];

interface Imported {
  readonly source: string;
  /** The name it is exported under; `*` for the whole module. */
  readonly name: string;
}

/** What a field's expression came to: what it is, and whether a value must be there. */
interface Read {
  field: Field;
  required: boolean;
}

/** The names a schema's function gives to what Astro hands it. */
interface Scope {
  /** `({ image }) => …` */
  readonly image?: string | undefined;
  /** `(context) => …`, used as `context.image()`. */
  readonly context?: string | undefined;
}

class TooMuch extends Error {}

export function parseContentConfig(source: string, fileName: string): AstroDraft {
  const nothing = (message: string, line = 0): AstroDraft => ({
    collections: [],
    notes: [{ line, message }],
  });
  if (source.length > LARGEST_CONFIG)
    return nothing(`${fileName} is too large to read. ${DECLARE}`);
  let program: Node;
  try {
    const typed = /\.m?ts$/.test(fileName);
    const file = parse(source, {
      sourceType: 'module',
      plugins: typed ? ['typescript'] : [],
    }) as unknown as Node;
    const found = child(file, 'program');
    if (!found) return nothing(`${fileName} could not be read. ${DECLARE}`);
    program = found;
  } catch (error) {
    const line = (error as { loc?: { line?: number } }).loc?.line ?? 0;
    // What the parser said may quote the file, so only the line is kept.
    return nothing(`${fileName} does not parse${line ? ` at line ${line}` : ''}. ${DECLARE}`, line);
  }
  try {
    return new Reader(program).read();
  } catch (error) {
    if (error instanceof TooMuch || error instanceof RangeError) {
      return nothing(`${fileName} is too intricate to read. ${DECLARE}`);
    }
    throw error;
  }
}

class Reader {
  private readonly imports = new Map<string, Imported>();
  private readonly constants = new Map<string, Node>();
  private readonly notes: Note[] = [];
  private steps = 0;
  private collection: string | undefined;

  constructor(private readonly program: Node) {
    for (const statement of children(program, 'body')) {
      if (statement.type === 'ImportDeclaration') this.addImport(statement);
      const declaration =
        statement.type === 'ExportNamedDeclaration' ? child(statement, 'declaration') : statement;
      if (declaration?.type === 'VariableDeclaration' && declaration.kind === 'const') {
        for (const each of children(declaration, 'declarations')) {
          const name = nameOf(child(each, 'id'));
          const value = child(each, 'init');
          if (name && value) this.constants.set(name, value);
        }
      }
    }
  }

  read(): AstroDraft {
    const exported = this.exported();
    if (!exported) {
      this.note(this.program, `No "export const collections = { … }" is here. ${DECLARE}`);
      return { collections: [], notes: this.notes };
    }
    const collections: DraftCollection[] = [];
    const value = this.resolve(exported);
    if (value?.type !== 'ObjectExpression') {
      this.note(exported, `The collections are not written out here. ${DECLARE}`);
    }
    for (const property of children(value, 'properties')) {
      const name = property.type === 'ObjectProperty' ? keyOf(property) : undefined;
      if (name === undefined) {
        this.note(
          property,
          `Collections added by a spread or a computed name are not read. ${DECLARE}`,
        );
        continue;
      }
      if (!NAME.test(name)) {
        this.note(property, `The collection "${name}" has a name plainwrite.json cannot hold.`);
        continue;
      }
      this.collection = name;
      const read = this.readCollection(name, child(property, 'value'));
      if (read) collections.push(read);
      this.collection = undefined;
    }
    return { collections: this.checkReferences(collections), notes: this.notes };
  }

  private addImport(statement: Node): void {
    const source = textOf(child(statement, 'source'));
    if (source === undefined) return;
    for (const specifier of children(statement, 'specifiers')) {
      const local = nameOf(child(specifier, 'local'));
      if (!local) continue;
      const imported = child(specifier, 'imported');
      const name =
        specifier.type === 'ImportNamespaceSpecifier'
          ? '*'
          : (nameOf(imported) ?? textOf(imported) ?? 'default');
      this.imports.set(local, { source, name });
    }
  }

  /** The expression exported as `collections`. */
  private exported(): Node | undefined {
    for (const statement of children(this.program, 'body')) {
      if (statement.type !== 'ExportNamedDeclaration') continue;
      const declaration = child(statement, 'declaration');
      for (const each of children(declaration, 'declarations')) {
        if (nameOf(child(each, 'id')) === 'collections') return child(each, 'init');
      }
      for (const specifier of children(statement, 'specifiers')) {
        if (nameOf(child(specifier, 'exported')) === 'collections') {
          return child(specifier, 'local');
        }
      }
    }
    return undefined;
  }

  private step(depth: number): void {
    this.steps += 1;
    if (this.steps > MOST_STEPS || depth > DEEPEST) throw new TooMuch();
  }

  /** An expression, a name of a constant of this file followed to what it is. */
  private resolve(node: Node | undefined, depth = 0): Node | undefined {
    this.step(depth);
    const value = bare(node);
    const name = nameOf(value);
    const constant = name === undefined ? undefined : this.constants.get(name);
    return constant ? this.resolve(constant, depth + 1) : value;
  }

  private note(node: Node | undefined, message: string, field?: string): void {
    if (this.notes.length >= 200) return;
    this.notes.push({ line: lineOf(node), collection: this.collection, field, message });
  }

  /** Whether an expression is a name imported from one of these modules as this. */
  private is(node: Node | undefined, name: string, ...sources: string[]): boolean {
    const local = nameOf(bare(node));
    const imported = local === undefined ? undefined : this.imports.get(local);
    return imported !== undefined && imported.name === name && sources.includes(imported.source);
  }

  private isZ(node: Node | undefined): boolean {
    const local = nameOf(bare(node));
    const imported = local === undefined ? undefined : this.imports.get(local);
    if (
      !imported ||
      !['astro/zod', 'astro:content', 'astro:schema', 'zod'].includes(imported.source)
    ) {
      return false;
    }
    return imported.name === 'z' || (imported.source !== 'astro:content' && imported.name === '*');
  }

  private readCollection(name: string, node: Node | undefined): DraftCollection | undefined {
    const call = this.resolve(node);
    const [argument] = children(call, 'arguments');
    const options = this.resolve(argument);
    if (
      call?.type !== 'CallExpression' ||
      !this.is(child(call, 'callee'), 'defineCollection', 'astro:content') ||
      options?.type !== 'ObjectExpression'
    ) {
      this.note(node, `"${name}" is not made here by defineCollection({ … }). ${DECLARE}`);
      return undefined;
    }
    let loader: Node | undefined;
    let schema: Node | undefined;
    for (const property of children(options, 'properties')) {
      const key = property.type === 'ObjectProperty' ? keyOf(property) : undefined;
      if (key === 'loader') loader = child(property, 'value');
      else if (key === 'schema') schema = child(property, 'value');
      else if (key === undefined) {
        this.note(property, `Part of "${name}" is not written out here. ${DECLARE}`);
      }
    }
    const place = this.readLoader(name, loader ?? options, loader !== undefined);
    return { name, ...place, fields: this.readSchema(schema) };
  }

  private readLoader(
    name: string,
    node: Node,
    given: boolean,
  ): Pick<DraftCollection, 'folder' | 'pattern'> {
    const none = (message: string) => {
      this.note(node, `${message} Say where "${name}" is in plainwrite.json.`);
      return { folder: undefined, pattern: undefined };
    };
    if (!given) return none(`"${name}" has no loader.`);
    const call = this.resolve(node);
    const callee = child(call, 'callee');
    if (call?.type !== 'CallExpression') return none('Its loader is not written out here.');
    if (this.is(callee, 'docsLoader', '@astrojs/starlight/loaders')) {
      return { folder: 'src/content/docs', pattern: STARLIGHT_PATTERN };
    }
    if (!this.is(callee, 'glob', 'astro/loaders')) {
      return none('Its loader is not Astro’s glob().');
    }
    const options = this.resolve(children(call, 'arguments')[0]);
    const values = new Map<string, Node | undefined>();
    for (const property of children(options, 'properties')) {
      const key = property.type === 'ObjectProperty' ? keyOf(property) : undefined;
      if (key !== undefined) values.set(key, this.resolve(child(property, 'value')));
    }
    const base = textOf(values.get('base'));
    const folder = base === undefined || /^[a-z]+:|^\//i.test(base) ? undefined : folderPath(base);
    const written = literalOf(values.get('pattern'));
    const pattern =
      typeof written === 'string' ||
      (Array.isArray(written) && written.every((each) => typeof each === 'string'))
        ? (written as string | string[])
        : undefined;
    if (!folder) {
      this.note(
        values.get('base') ?? call,
        `The folder of "${name}" is not written out here as a folder of the site. ${DECLARE}`,
      );
    }
    if (pattern === undefined) {
      this.note(
        values.get('pattern') ?? call,
        `The pattern of "${name}" is not written out here. ${DECLARE}`,
      );
    }
    return { folder: folder || undefined, pattern };
  }

  private readSchema(node: Node | undefined): Field[] {
    if (!node) {
      this.note(this.program, `It has no schema, so its fields are not known. ${DECLARE}`);
      return [];
    }
    let value = this.resolve(node);
    let scope: Scope = {};
    if (
      value?.type === 'ArrowFunctionExpression' ||
      value?.type === 'FunctionExpression' ||
      value?.type === 'ObjectMethod'
    ) {
      scope = this.scopeOf(children(value, 'params')[0]);
      value = this.resolve(this.returned(value));
    }
    return this.objectFields(value, scope, 0) ?? this.starlight(value, scope) ?? this.unread(node);
  }

  private unread(node: Node): Field[] {
    this.note(node, `Its schema is not written out here. ${DECLARE}`);
    return [];
  }

  private scopeOf(parameter: Node | undefined): Scope {
    if (parameter?.type === 'Identifier') return { context: nameOf(parameter) };
    for (const property of children(parameter, 'properties')) {
      if (keyOf(property) === 'image') return { image: nameOf(child(property, 'value')) };
    }
    return {};
  }

  /** What a function gives back, when it says so at once: an expression, or one `return` in its body. */
  private returned(fn: Node): Node | undefined {
    const body = child(fn, 'body');
    if (body?.type !== 'BlockStatement') return body;
    const statements = children(body, 'body');
    // A body that does more than return may change what it returns.
    const [only] = statements;
    return statements.length === 1 && only?.type === 'ReturnStatement'
      ? child(only, 'argument')
      : undefined;
  }

  /** The fields of `z.object({ … })` and of what is chained on it; nothing for another expression. */
  private objectFields(node: Node | undefined, scope: Scope, depth: number): Field[] | undefined {
    this.step(depth);
    if (node?.type !== 'CallExpression') return undefined;
    const callee = this.resolve(child(node, 'callee'));
    if (callee?.type !== 'MemberExpression') return undefined;
    const method = nameOf(child(callee, 'property')) ?? '';
    const on = child(callee, 'object');
    if (this.isZ(on)) {
      if (!['object', 'strictObject', 'looseObject'].includes(method)) return undefined;
      return this.shape(this.resolve(children(node, 'arguments')[0]), scope, depth + 1);
    }
    const fields = this.objectFields(this.resolve(on), scope, depth + 1);
    if (!fields) return undefined;
    if (method === 'extend') {
      const more = this.shape(this.resolve(children(node, 'arguments')[0]), scope, depth + 1);
      const names = new Set(more.map((field) => field.name));
      return [...fields.filter((field) => !names.has(field.name)), ...more];
    }
    if (
      !['strict', 'passthrough', 'strip', 'loose', 'describe', 'meta', 'readonly'].includes(method)
    ) {
      this.note(node, `.${method}() on the schema is not read. Check its fields.`);
    }
    return fields;
  }

  private shape(node: Node | undefined, scope: Scope, depth: number): Field[] {
    if (node?.type !== 'ObjectExpression') {
      this.note(node, `These fields are not written out here. ${DECLARE}`);
      return [];
    }
    const fields = new Map<string, Field>();
    for (const property of children(node, 'properties')) {
      const name = property.type === 'ObjectProperty' ? keyOf(property) : undefined;
      if (name === undefined) {
        this.note(property, `Fields added by a spread or a computed name are not read. ${DECLARE}`);
        continue;
      }
      if (!NAME.test(name)) {
        this.note(property, `The field "${name}" has a name plainwrite.json cannot hold.`, name);
        continue;
      }
      const read = this.type(child(property, 'value'), name, scope, depth + 1);
      if (!read) continue;
      const { field, required } = read;
      fields.set(name, required ? { ...field, required: true } : field);
    }
    return [...fields.values()];
  }

  /** What one field's expression is. Nothing, with a note, for what cannot be seen in the text. */
  private type(
    node: Node | undefined,
    name: string,
    scope: Scope,
    depth: number,
  ): Read | undefined {
    this.step(depth);
    const value = this.resolve(node);
    const unread = (what: string) => {
      this.note(value ?? node, `"${name}": ${what} ${DECLARE}`, name);
      return undefined;
    };
    if (value?.type !== 'CallExpression') return unread('its type is not written out here.');
    const args = children(value, 'arguments');
    const callee = this.resolve(child(value, 'callee'));
    const found = (field: Field): Read => ({ field, required: true });

    if (callee?.type === 'Identifier') {
      if (nameOf(callee) === scope.image) return found({ name, type: 'image' });
      if (this.is(callee, 'reference', 'astro:content')) {
        const to = textOf(args[0]);
        return to !== undefined && NAME.test(to)
          ? found({ name, type: 'reference', collection: to })
          : unread('the collection it refers to is not written out here.');
      }
      return unread(`${nameOf(callee)}() is not one of Zod’s or Astro’s.`);
    }
    if (callee?.type !== 'MemberExpression') return unread('its type is not written out here.');
    const method = nameOf(child(callee, 'property')) ?? '';
    const on = bare(child(callee, 'object'));
    if (scope.context !== undefined && nameOf(on) === scope.context && method === 'image') {
      return found({ name, type: 'image' });
    }
    if (this.isZ(on)) return this.constructed(method, args, name, scope, depth, unread);
    // `z.coerce.date()` and `z.iso.datetime()`.
    if (on?.type === 'MemberExpression' && this.isZ(child(on, 'object'))) {
      const group = nameOf(child(on, 'property'));
      if (group === 'coerce') return this.constructed(method, args, name, scope, depth, unread);
      if (group === 'iso' && (method === 'date' || method === 'datetime')) {
        return found({ name, type: 'date', ...(method === 'datetime' ? { time: true } : {}) });
      }
      return unread(`z.${group}.${method}() is not read.`);
    }
    const inner = this.type(on, name, scope, depth + 1);
    return inner && this.chained(inner, method, args, value, name);
  }

  /** `z.method(...)`. */
  private constructed(
    method: string,
    args: readonly Node[],
    name: string,
    scope: Scope,
    depth: number,
    unread: (what: string) => undefined,
  ): Read | undefined {
    const found = (field: Field): Read => ({ field, required: true });
    const [first] = args;
    switch (method) {
      case 'string':
      case 'email':
      case 'url':
      case 'uuid':
        return found({ name, type: 'text' });
      case 'number':
        return found({ name, type: 'number' });
      case 'int':
        return found({ name, type: 'number', step: 1 });
      case 'boolean':
        return found({ name, type: 'boolean' });
      case 'date':
        return found({ name, type: 'date' });
      case 'enum':
        return (
          this.choices(name, literalOf(this.resolve(first))) ??
          unread('its choices are not written out here.')
        );
      case 'literal': {
        const value = literalOf(this.resolve(first));
        return (
          this.choices(name, value === undefined ? undefined : [value]) ??
          unread('its value is not a choice of text.')
        );
      }
      case 'union': {
        const list = this.resolve(first);
        const values = children(list, 'elements').map((each) => {
          const call = this.resolve(each);
          const callee = child(call, 'callee');
          return callee?.type === 'MemberExpression' &&
            this.isZ(child(callee, 'object')) &&
            nameOf(child(callee, 'property')) === 'literal'
            ? literalOf(this.resolve(children(call, 'arguments')[0]))
            : undefined;
        });
        const written = values.every((each): each is Literal => each !== undefined);
        return (
          (written ? this.choices(name, values) : undefined) ??
          unread('a union of anything but choices of text is not read.')
        );
      }
      case 'array': {
        const item = this.type(first, name, scope, depth + 1);
        return item ? (this.listOf(item) ?? unread('a list of these is not read.')) : undefined;
      }
      case 'object':
      case 'strictObject':
      case 'looseObject':
        return found({
          name,
          type: 'object',
          fields: this.shape(this.resolve(first), scope, depth + 1),
        });
      case 'optional':
      case 'nullable':
      case 'nullish': {
        const inner = this.type(first, name, scope, depth + 1);
        return inner && { ...inner, required: false };
      }
      default:
        return unread(`z.${method}() is not read.`);
    }
  }

  private choices(name: string, value: Literal | undefined): Read | undefined {
    if (!Array.isArray(value) || value.length === 0) return undefined;
    if (!value.every((each): each is string => typeof each === 'string' && each !== '')) {
      return undefined;
    }
    return { field: { name, type: 'select', options: [...new Set(value)] }, required: true };
  }

  private listOf({ field }: Read): Read | undefined {
    const { name } = field;
    if (field.type === 'text' || field.type === 'number') {
      return { field: { name, type: 'list', of: field.type }, required: true };
    }
    if (field.type === 'select') {
      return {
        field: { name, type: 'list', of: 'select', options: field.options },
        required: true,
      };
    }
    return undefined;
  }

  /** What `.method()` on a field makes of it. */
  private chained(
    read: Read,
    method: string,
    args: readonly Node[],
    node: Node,
    name: string,
  ): Read {
    const { field } = read;
    const first = literalOf(this.resolve(args[0]));
    switch (method) {
      case 'optional':
      case 'nullable':
      case 'nullish':
        return { field, required: false };
      case 'default':
      case 'prefault': {
        const value = defaultFor(field, first);
        if (value === undefined) {
          this.note(node, `"${name}": its default is not a value written out here.`, name);
          return { field, required: false };
        }
        return { field: { ...field, default: value } as Field, required: false };
      }
      case 'describe':
        return typeof first === 'string'
          ? { ...read, field: { ...field, help: first.slice(0, 500) } }
          : read;
      case 'min':
      case 'gte':
      case 'max':
      case 'lte':
        if (field.type === 'number' && typeof first === 'number') {
          const key = method === 'min' || method === 'gte' ? 'min' : 'max';
          return { ...read, field: { ...field, [key]: first } };
        }
        return read;
      case 'int':
        return field.type === 'number' ? { ...read, field: { ...field, step: 1 } } : read;
      case 'array':
        return this.listOf(read) ?? read;
      case 'datetime':
        return field.type === 'text'
          ? { ...read, field: { name, type: 'date', time: true } }
          : read;
      // These narrow what a value may be and not what it is: the site's build holds it to them.
      case 'email':
      case 'url':
      case 'uuid':
      case 'length':
      case 'nonempty':
      case 'regex':
      case 'startsWith':
      case 'endsWith':
      case 'includes':
      case 'trim':
      case 'positive':
      case 'nonnegative':
      case 'negative':
      case 'gt':
      case 'lt':
      case 'multipleOf':
      case 'finite':
      case 'safe':
      case 'strict':
      case 'passthrough':
      case 'readonly':
      case 'brand':
      case 'meta':
      case 'catch':
        return read;
      default:
        this.note(node, `"${name}": .${method}() is not read. Check the field.`, name);
        return read;
    }
  }

  private starlight(node: Node | undefined, scope: Scope): Field[] | undefined {
    if (
      node?.type !== 'CallExpression' ||
      !this.is(child(node, 'callee'), 'docsSchema', '@astrojs/starlight/schema')
    ) {
      return undefined;
    }
    const options = this.resolve(children(node, 'arguments')[0]);
    const fields = starlightFields();
    for (const property of children(options, 'properties')) {
      if (property.type !== 'ObjectProperty' || keyOf(property) !== 'extend') continue;
      let value = this.resolve(child(property, 'value'));
      let inner = scope;
      if (value?.type === 'ArrowFunctionExpression') {
        inner = this.scopeOf(children(value, 'params')[0]);
        value = this.resolve(this.returned(value));
      }
      const more = this.objectFields(value, inner, 0);
      if (!more) {
        this.note(property, `Fields added to Starlight’s are not written out here. ${DECLARE}`);
        continue;
      }
      const names = new Set(more.map((field) => field.name));
      return [...fields.filter((field) => !names.has(field.name)), ...more];
    }
    return fields;
  }

  /** A reference to a collection that is not among those read is left out, and said. */
  private checkReferences(collections: DraftCollection[]): DraftCollection[] {
    const names = new Set(collections.map((collection) => collection.name));
    const keep = (fields: readonly Field[], collection: string): Field[] =>
      fields.flatMap((field): Field[] => {
        if (field.type === 'object') return [{ ...field, fields: keep(field.fields, collection) }];
        if (field.type !== 'reference' || names.has(field.collection)) return [field];
        this.collection = collection;
        this.note(
          undefined,
          `"${field.name}" refers to "${field.collection}", which is not read here. ${DECLARE}`,
          field.name,
        );
        this.collection = undefined;
        return [];
      });
    return collections.map((each) => ({ ...each, fields: keep(each.fields, each.name) }));
  }
}

/** A default as the field's kind holds it, or nothing where the value written is not one. */
function defaultFor(field: Field, value: Literal | undefined): unknown {
  const kind = typeof value;
  switch (field.type) {
    case 'text':
    case 'image':
    case 'reference':
      return kind === 'string' ? value : undefined;
    case 'number':
      return kind === 'number' ? value : undefined;
    case 'boolean':
      return kind === 'boolean' ? value : undefined;
    case 'date':
      return kind === 'string' ? value : undefined;
    case 'select':
      return kind === 'string' && field.options.includes(value as string) ? value : undefined;
    case 'list':
      return Array.isArray(value) &&
        value.every((each) => typeof each === 'string' || typeof each === 'number') &&
        (field.of !== 'select' || value.every((each) => field.options?.includes(String(each))))
        ? value
        : undefined;
    default:
      return undefined;
  }
}
