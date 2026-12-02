import type { Field } from '../site/schema';
import type { FieldProblem } from './validate';

/**
 * **What a draft's values come to, type by type** (DESIGN.md §6.2): one table, which the unit tests hold the validator to on the server
 * (`validate.test.ts`) and the browser tests hold it to in Chromium and WebKit (`e2e/validation.spec.ts`). It is data alone, as a draft
 * stores values.
 */
export interface ValidationCase {
  readonly fields: Field[];
  readonly values: Record<string, unknown>;
  readonly ids: Record<string, string[]>;
  readonly problems: FieldProblem[];
}

const IDS = { authors: ['asha', 'team/ben'], empty: [] };

/** One field given a value, `undefined` leaving it out, with every problem there then is: none where it holds. */
function given(field: Field, value: unknown, problems: FieldProblem[]): ValidationCase {
  return {
    fields: [field],
    values: value === undefined ? {} : { [field.name]: value },
    ids: IDS,
    problems,
  };
}

/** The values a field holds, and those it does not, each with the one message it is told. */
function table(
  field: Field,
  holds: readonly unknown[],
  fails: readonly (readonly [unknown, string])[] = [],
): ValidationCase[] {
  return [
    ...holds.map((value) => given(field, value, [])),
    ...fails.map(([value, message]) => given(field, value, [{ path: [field.name], message }])),
  ];
}

const required = <T extends Field>(field: T): T => ({ ...field, required: true });

const text: Field = { name: 'title', type: 'text' };
const multiline: Field = { name: 'description', type: 'text', multiline: true };
const number: Field = { name: 'order', type: 'number' };
const bounded: Field = { name: 'rating', type: 'number', min: 1, max: 5, step: 1 };
const boolean: Field = { name: 'draft', type: 'boolean', default: false };
const date: Field = { name: 'pubDate', label: 'Published', type: 'date' };
const moment: Field = { name: 'startsAt', type: 'date', time: true };
const select: Field = { name: 'kind', type: 'select', options: ['note', 'essay'] };
const choices: Field = { ...select, name: 'kinds', multiple: true };
const crowded: Field = {
  name: 'letter',
  type: 'select',
  options: 'abcdefghijk'.split(''),
};
const texts: Field = { name: 'tags', type: 'list', of: 'text' };
const numbers: Field = { name: 'years', type: 'list', of: 'number' };
const picked: Field = { name: 'topics', type: 'list', of: 'select', options: ['a', 'b'] };
const image: Field = { name: 'heroImage', type: 'image' };
const reference: Field = { name: 'author', type: 'reference', collection: 'authors' };
const group: Field = {
  name: 'seo',
  label: 'SEO',
  type: 'object',
  fields: [
    { name: 'title', type: 'text', required: true },
    { name: 'priority', type: 'number', max: 10 },
    {
      name: 'card',
      type: 'object',
      fields: [{ name: 'picture', type: 'image', required: true }],
    },
  ],
};

const DATE = 'should be a date, such as 2026-01-31.';
const IMAGE =
  'should be a path from the entry’s file, such as ./photo.jpg, not a web address or a path from the site’s root.';
const ENTRY = 'should name an entry of “authors”.';

export const CASES: ValidationCase[] = [
  ...table(
    required(text),
    ['A title', '', '  ', '2026-01-05'],
    [
      [undefined, 'Title is required.'],
      [null, 'Title is required.'],
      [2026, 'Title should be text.'],
      [false, 'Title should be text.'],
      [['A'], 'Title should be text.'],
      [{ a: 1 }, 'Title should be text.'],
    ],
  ),
  ...table(multiline, [undefined, null, 'One\ntwo'], [[1, 'Description should be text.']]),

  ...table(
    required(number),
    [0, -3, 2.5],
    [
      [undefined, 'Order is required.'],
      ['2', 'Order should be a number.'],
      ['', 'Order should be a number.'],
      [true, 'Order should be a number.'],
      [[1], 'Order should be a number.'],
    ],
  ),
  ...table(
    bounded,
    // `step` is the control's; the site's build knows nothing of it.
    [undefined, 1, 5, 2.5],
    [
      [0.5, 'Rating should be 1 or more.'],
      [0, 'Rating should be 1 or more.'],
      [5.01, 'Rating should be 5 or less.'],
    ],
  ),

  ...table(
    required(boolean),
    [true, false],
    [
      [undefined, 'Draft is required.'],
      ['true', 'Draft should be true or false.'],
      [0, 'Draft should be true or false.'],
    ],
  ),

  ...table(
    required(date),
    [
      '2026-01-31',
      '2026-1-3',
      '2026-01-31T09:30',
      '2026-01-31 09:30:00+05:30',
      '2024-02-29T00:00:00Z',
      'Jul 08 2022',
      '8 July 2022',
    ],
    [
      [undefined, 'Published is required.'],
      ['', `Published ${DATE}`],
      ['soon', `Published ${DATE}`],
      ['2026-02-29', `Published ${DATE}`],
      ['2026-13-01', `Published ${DATE}`],
      ['2026-01-31T24:00', `Published ${DATE}`],
      // Engines read these differently from one another, so none is taken.
      ['01/02/2026', `Published ${DATE}`],
      ['2026', `Published ${DATE}`],
      [20260131, `Published ${DATE}`],
    ],
  ),
  // A day alone is a date to a field that has a time as well.
  ...table(
    moment,
    [undefined, '2026-01-31', '2026-01-31T18:00:00Z'],
    [['18:00', `Starts at ${DATE}`]],
  ),

  ...table(
    required(select),
    ['note', 'essay'],
    [
      [undefined, 'Kind is required.'],
      ['Note', 'Kind should be one of its choices: note, essay.'],
      ['', 'Kind should be one of its choices: note, essay.'],
      [['note'], 'Kind should be one of its choices: note, essay.'],
    ],
  ),
  ...table(crowded, ['k'], [['z', 'Letter should be one of its choices.']]),
  ...table(
    required(choices),
    [[], ['note'], ['essay', 'note', 'note']],
    [
      [undefined, 'Kinds is required.'],
      ['note', 'Kinds should be a list of choices.'],
    ],
  ),
  given(
    choices,
    ['note', 'poem', 3],
    [
      { path: ['kinds', 1], message: 'Kinds, item 2, should be one of its choices: note, essay.' },
      { path: ['kinds', 2], message: 'Kinds, item 3, should be one of its choices: note, essay.' },
    ],
  ),

  ...table(
    required(texts),
    [[], ['a', '']],
    [
      [undefined, 'Tags is required.'],
      ['a, b', 'Tags should be a list.'],
      [{ 0: 'a' }, 'Tags should be a list.'],
    ],
  ),
  given(
    texts,
    ['a', 2, null],
    [
      { path: ['tags', 1], message: 'Tags, item 2, should be text.' },
      { path: ['tags', 2], message: 'Tags, item 3, should be text.' },
    ],
  ),
  ...table(numbers, [[], [2025, 2026]]),
  given(numbers, ['2025'], [{ path: ['years', 0], message: 'Years, item 1, should be a number.' }]),
  ...table(picked, [[], ['b', 'a']]),
  given(
    picked,
    ['c'],
    [{ path: ['topics', 0], message: 'Topics, item 1, should be one of its choices: a, b.' }],
  ),

  ...table(
    required(image),
    [
      './photo.jpg',
      'photo.jpg',
      '../../assets/photo.jpg',
      // A path an alias of the site's own makes.
      '@assets/photo.jpg',
      '~/assets/photo.jpg',
    ],
    [
      [undefined, 'Hero image is required.'],
      ['', `Hero image ${IMAGE}`],
      ['/images/photo.jpg', `Hero image ${IMAGE}`],
      ['//example.com/photo.jpg', `Hero image ${IMAGE}`],
      ['https://example.com/photo.jpg', `Hero image ${IMAGE}`],
      ['data:image/png;base64,AAAA', `Hero image ${IMAGE}`],
      ['C:\\photo.jpg', `Hero image ${IMAGE}`],
      ['\\photo.jpg', `Hero image ${IMAGE}`],
      [{ src: './photo.jpg' }, `Hero image ${IMAGE}`],
    ],
  ),

  ...table(
    required(reference),
    ['asha', 'team/ben'],
    [
      [undefined, 'Author is required.'],
      ['Asha', `Author ${ENTRY}`],
      ['ben', `Author ${ENTRY}`],
      ['', `Author ${ENTRY}`],
      [{ collection: 'authors', id: 'asha' }, `Author ${ENTRY}`],
    ],
  ),
  ...table(
    { ...reference, collection: 'empty' },
    [undefined],
    [['asha', 'Author should name an entry of “empty”.']],
  ),
  // Entries that were not read are never taken to hold it, whatever the collection is called.
  ...['notes', 'constructor'].flatMap((collection) =>
    table(
      { ...reference, collection },
      [undefined],
      [['asha', `Author could not be checked: the entries of “${collection}” were not read.`]],
    ),
  ),

  ...table(group, [
    undefined,
    null,
    { title: 'T' },
    { title: 'T', priority: 10, card: { picture: './a.png' }, unknown: 7 },
  ]),
  ...table(
    required(group),
    [{ title: '' }],
    [
      [undefined, 'SEO is required.'],
      ['T', 'SEO should be a group of fields.'],
      [['T'], 'SEO should be a group of fields.'],
    ],
  ),
  given(group, { priority: 11, card: {} }, [
    { path: ['seo', 'title'], message: 'SEO: Title is required.' },
    { path: ['seo', 'priority'], message: 'SEO: Priority should be 10 or less.' },
    { path: ['seo', 'card', 'picture'], message: 'SEO: Card: Picture is required.' },
  ]),

  // A hidden field is held to its type too: the site's build is.
  ...table({ ...required(text), hidden: true }, ['kept'], [[undefined, 'Title is required.']]),
  // A name that every object has is not a value of the draft.
  ...table(
    { name: 'constructor', type: 'text', required: true },
    ['built'],
    [[undefined, 'Constructor is required.']],
  ),
  // Every field's problems, in the fields' order; what the model does not name is not looked at.
  {
    fields: [required(text), required(date), boolean],
    values: { draft: 'no', extra: { anything: true }, pubDate: 'never' },
    ids: {},
    problems: [
      { path: ['title'], message: 'Title is required.' },
      { path: ['pubDate'], message: `Published ${DATE}` },
      { path: ['draft'], message: 'Draft should be true or false.' },
    ],
  },
];
