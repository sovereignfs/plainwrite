import { z } from 'zod';
import { folderPath, isBranch } from '../provider/names';

/**
 * **The format of `plainwrite.json`** (DESIGN.md §6.1, §6.2), the one source of what a site's collections and fields are. The JSON Schema
 * served at `/schema/v1.json` is made from this, and the loader (`load.ts`) holds a file to it and to what a schema cannot say (names that
 * point at each other). Pure.
 */
export const VERSION = 1;

/** A collection's or a field's name: it becomes part of a path, an address and a stored row. A frontmatter key may hold a hyphen. */
const NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;

const name = z
  .string()
  .regex(NAME, 'a name is letters, digits, "_" or "-", and does not start with a digit or "-"');
const words = z.string().min(1).max(200);

/** A folder of the repository, from its root. Never the root itself, and never out of it. */
const folder = z
  .string()
  .max(300)
  .refine((value) => Boolean(folderPath(value)), {
    message: 'a folder of the repository, such as "src/content/blog", with no ".." in it',
  });

/** A pattern of file names under a folder; `!` at its start excludes. */
const pattern = z
  .string()
  .min(1)
  .max(200)
  .refine((value) => !/(^|\/)\.\.(\/|$)/.test(value) && !/^!?\//.test(value), {
    message:
      'a pattern under the folder, such as "**/*.{md,mdx}", with no ".." and no "/" at its start',
  });

const common = {
  name,
  label: words.optional(),
  help: z.string().max(500).optional(),
  required: z.boolean().optional(),
  /** Kept in the file and not shown. */
  hidden: z.boolean().optional(),
};

const options = z.array(z.string().min(1).max(200)).min(1).max(200);

const text = z.strictObject({
  ...common,
  type: z.literal('text'),
  multiline: z.boolean().optional(),
  default: z.string().optional(),
});
const number = z.strictObject({
  ...common,
  type: z.literal('number'),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  default: z.number().optional(),
});
const boolean = z.strictObject({
  ...common,
  type: z.literal('boolean'),
  default: z.boolean().optional(),
});
const date = z.strictObject({
  ...common,
  type: z.literal('date'),
  /** A date and a time of day, not a date alone. */
  time: z.boolean().optional(),
  default: z.string().optional(),
});
const select = z.strictObject({
  ...common,
  type: z.literal('select'),
  options,
  multiple: z.boolean().optional(),
  default: z.union([z.string(), z.array(z.string())]).optional(),
});
const list = z.strictObject({
  ...common,
  type: z.literal('list'),
  of: z.enum(['text', 'number', 'select']),
  /** The choices, for a list of `select`. */
  options: options.optional(),
  default: z.array(z.union([z.string(), z.number()])).optional(),
});
const image = z.strictObject({
  ...common,
  type: z.literal('image'),
  default: z.string().optional(),
});
const reference = z.strictObject({
  ...common,
  type: z.literal('reference'),
  collection: name,
  default: z.string().optional(),
});
const object = z.strictObject({
  ...common,
  type: z.literal('object'),
  get fields(): z.ZodArray<typeof field> {
    return z.array(field).max(100);
  },
});

const field: z.ZodType<Field> = z.lazy(() =>
  z.discriminatedUnion('type', [
    text,
    number,
    boolean,
    date,
    select,
    list,
    image,
    reference,
    object,
  ]),
);

interface Common {
  name: string;
  label?: string | undefined;
  help?: string | undefined;
  required?: boolean | undefined;
  hidden?: boolean | undefined;
}

export type Field = Common &
  (
    | { type: 'text'; multiline?: boolean | undefined; default?: string | undefined }
    | {
        type: 'number';
        min?: number | undefined;
        max?: number | undefined;
        step?: number | undefined;
        default?: number | undefined;
      }
    | { type: 'boolean'; default?: boolean | undefined }
    | { type: 'date'; time?: boolean | undefined; default?: string | undefined }
    | {
        type: 'select';
        options: string[];
        multiple?: boolean | undefined;
        default?: string | string[] | undefined;
      }
    | {
        type: 'list';
        of: 'text' | 'number' | 'select';
        options?: string[] | undefined;
        default?: (string | number)[] | undefined;
      }
    | { type: 'image'; default?: string | undefined }
    | { type: 'reference'; collection: string; default?: string | undefined }
    | { type: 'object'; fields: Field[] }
  );

export type FieldType = Field['type'];

const collection = z.strictObject({
  name,
  label: words.optional(),
  folder,
  pattern: z.union([pattern, z.array(pattern).min(1).max(20)]).optional(),
  create: z
    .strictObject({
      format: z.enum(['md', 'mdx']),
      /** The file's name, from `{slug}`, `{yyyy}`, `{mm}`, `{dd}` and fields' names, folders included. */
      filename: z.string().min(1).max(200),
    })
    .optional(),
  fields: z.array(field).max(200),
  summary: z.array(name).max(10).optional(),
  sort: z.strictObject({ field: name, order: z.enum(['asc', 'desc']) }).optional(),
});

export const siteSchema = z.strictObject({
  $schema: z.string().max(500).optional(),
  version: z.literal(VERSION),
  engine: z.literal('astro'),
  branch: z.string().refine(isBranch, { message: 'the name of a branch' }).optional(),
  site: z
    .strictObject({
      url: z.url({
        protocol: /^https?$/,
        message: 'the address of the site, such as https://example.com',
      }),
    })
    .optional(),
  media: z
    .strictObject({
      folder,
      reference: z.enum(['relative', 'public']).optional(),
    })
    .optional(),
  collections: z.array(collection).max(100),
});

export type Site = z.infer<typeof siteSchema>;
export type Collection = Site['collections'][number];

/** The pattern a collection that names none has. */
export const DEFAULT_PATTERN = '**/*.{md,mdx}';

/** The JSON Schema (draft 2020-12) of the format, for editors. */
export function jsonSchema(id: string): Record<string, unknown> {
  return {
    ...(z.toJSONSchema(siteSchema, { io: 'input', unrepresentable: 'any' }) as Record<
      string,
      unknown
    >),
    $id: id,
    title: 'plainwrite.json, version 1',
  };
}
