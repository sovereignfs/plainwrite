import { describe, expect, it } from 'vitest';
import { compare, resolve, type Values } from './compare';

/** The comparison of a draft with a file that changed, by a hand-made table of cases (DESIGN.md §10.2). */
const values = (fields: Record<string, unknown>, body = 'A\nB\nC\n'): Values => ({ fields, body });
const BASE = values({ title: 'Base', tags: ['a'], draft: false });

describe('fields', () => {
  it('has no row for what nobody changed, or both changed alike', () => {
    const same = compare(BASE, BASE, BASE);
    expect(same.fields).toEqual([]);
    const alike = compare(
      BASE,
      values({ ...BASE.fields, title: 'Both' }),
      values({ ...BASE.fields, title: 'Both' }),
    );
    expect(alike.fields).toEqual([]);
  });

  it('takes what only the file changed, and what only the draft changed, without asking', () => {
    const result = compare(
      BASE,
      values({ title: 'Draft title', tags: ['a'], draft: false }),
      values({ title: 'Base', tags: ['a', 'b'], draft: false }),
    );
    expect(result.fields).toEqual([
      { name: 'title', state: 'draft', base: 'Base', draft: 'Draft title', theirs: 'Base' },
      { name: 'tags', state: 'theirs', base: ['a'], draft: ['a'], theirs: ['a', 'b'] },
    ]);
    const settled = resolve(result, values({ title: 'Base', tags: ['a', 'b'], draft: false }));
    expect(settled).toMatchObject({ openFields: [], openBody: 0 });
    expect(settled.values?.fields).toEqual({
      title: 'Draft title',
      tags: ['a', 'b'],
      draft: false,
    });
  });

  it('asks for a field both changed, differently, and gives no values until it is chosen', () => {
    const draft = values({ ...BASE.fields, title: 'Mine' });
    const theirs = values({ ...BASE.fields, title: 'Theirs' });
    const result = compare(BASE, draft, theirs);
    expect(result.fields).toEqual([
      { name: 'title', state: 'conflict', base: 'Base', draft: 'Mine', theirs: 'Theirs' },
    ]);
    expect(resolve(result, theirs)).toEqual({ values: null, openFields: ['title'], openBody: 0 });
    expect(resolve(result, theirs, { fields: { title: 'draft' } }).values?.fields.title).toBe(
      'Mine',
    );
    expect(resolve(result, theirs, { fields: { title: 'theirs' } }).values?.fields.title).toBe(
      'Theirs',
    );
    expect(
      resolve(result, theirs, { fields: { title: { value: 'Typed' } } }).values?.fields.title,
    ).toBe('Typed');
  });

  it('knows a field one side added or removed', () => {
    const draft = values({ title: 'Base', tags: ['a'], extra: 'new' });
    const theirs = values({ title: 'Base', tags: ['a'], draft: false });
    const result = compare(BASE, draft, theirs);
    // The draft left `draft` out, which the file did not touch: the draft removed it.
    expect(result.fields.map((row) => [row.name, row.state])).toEqual([
      ['draft', 'draft'],
      ['extra', 'draft'],
    ]);
    const settled = resolve(result, theirs).values?.fields;
    expect(settled).toEqual({ title: 'Base', tags: ['a'], extra: 'new' });
    // The draft removing a field the file did not touch removes it.
    const removed = compare(BASE, values({ title: 'Base', tags: ['a'] }), BASE);
    expect(resolve(removed, BASE).values?.fields).toEqual({ title: 'Base', tags: ['a'] });
  });

  it('settles a field the draft removed and the file changed, as the person chooses', () => {
    const result = compare(
      BASE,
      values({ title: 'Base', draft: false }),
      values({ ...BASE.fields, tags: ['z'] }),
    );
    expect(result.fields[0]).toMatchObject({
      name: 'tags',
      state: 'conflict',
      draft: undefined,
      theirs: ['z'],
    });
    expect(
      resolve(result, values({ ...BASE.fields, tags: ['z'] }), { fields: { tags: 'draft' } }).values
        ?.fields,
    ).toEqual({
      title: 'Base',
      draft: false,
    });
  });
});

describe('the body', () => {
  const body = (draft: string, theirs: string, base = 'A\nB\nC\n') =>
    compare(values({}, base), values({}, draft), values({}, theirs)).body;

  it('needs nothing where it is the same, or one side left it alone', () => {
    expect(body('A\nB\nC\n', 'A\nB\nC\n').state).toBe('unchanged');
    expect(body('A\nX\nC\n', 'A\nX\nC\n').state).toBe('same');
    expect(body('A\nX\nC\n', 'A\nB\nC\n').state).toBe('draft');
    expect(body('A\nB\nC\n', 'A\nX\nC\n').state).toBe('theirs');
  });

  it('merges clean hunks of both sides and applies them', () => {
    const result = compare(
      values({}, 'A\nB\nC\nD\nE\n'),
      values({}, 'A1\nB\nC\nD\nE\n'),
      values({}, 'A\nB\nC\nD\nE5\n'),
    );
    expect(result.body.state).toBe('merged');
    expect(resolve(result, values({}, 'A\nB\nC\nD\nE5\n')).values?.body).toBe('A1\nB\nC\nD\nE5\n');
  });

  it('shows hunks that clash, and gives no body until each is chosen', () => {
    const base = 'A\nB\nC\nD\nE\n';
    const result = compare(
      values({}, base),
      values({}, 'A\nmine\nC\nD\nE\n'),
      values({}, 'A\ntheirs\nC\nD\nE\n'),
    );
    expect(result.body.state).toBe('conflict');
    expect(result.body.merge?.conflicts).toBe(1);
    const theirs = values({}, 'A\ntheirs\nC\nD\nE\n');
    expect(resolve(result, theirs)).toMatchObject({ values: null, openBody: 1 });
    expect(resolve(result, theirs, { body: ['ours'] }).values?.body).toBe('A\nmine\nC\nD\nE\n');
    expect(resolve(result, theirs, { body: ['theirs'] }).values?.body).toBe('A\ntheirs\nC\nD\nE\n');
    expect(resolve(result, theirs, { body: ['both'] }).values?.body).toBe(
      'A\nmine\ntheirs\nC\nD\nE\n',
    );
    expect(resolve(result, theirs, { body: [{ text: 'wrote\n' }] }).values?.body).toBe(
      'A\nwrote\nC\nD\nE\n',
    );
  });

  it('takes a body the person wrote whole, and that settles every stretch', () => {
    const result = compare(
      values({}, 'A\nB\n'),
      values({}, 'A\nmine\n'),
      values({}, 'A\ntheirs\n'),
    );
    expect(
      resolve(result, values({}, 'A\ntheirs\n'), { body: { text: 'All new.\n' } }).values?.body,
    ).toBe('All new.\n');
  });

  it('keeps the bytes of lines neither side touched, line endings included', () => {
    const base = 'A\r\nB\r\nC\r\nD\r\n';
    const result = compare(
      values({}, base),
      values({}, 'A1\r\nB\r\nC\r\nD\r\n'),
      values({}, 'A\r\nB\r\nC\r\nD1\r\n'),
    );
    expect(resolve(result, values({}, 'A\r\nB\r\nC\r\nD1\r\n')).values?.body).toBe(
      'A1\r\nB\r\nC\r\nD1\r\n',
    );
  });
});

describe('both together', () => {
  it('is complete only when every field and every stretch is settled, and nothing is half-resolved', () => {
    const base = values({ title: 'Base' }, 'A\nB\nC\n');
    const draft = values({ title: 'Mine' }, 'A\nmine\nC\n');
    const theirs = values({ title: 'Theirs' }, 'A\ntheirs\nC\n');
    const result = compare(base, draft, theirs);
    expect(resolve(result, theirs, { fields: { title: 'draft' } })).toMatchObject({
      values: null,
      openBody: 1,
      openFields: [],
    });
    expect(resolve(result, theirs, { body: ['ours'] })).toMatchObject({
      values: null,
      openFields: ['title'],
    });
    expect(
      resolve(result, theirs, { fields: { title: 'theirs' }, body: ['theirs'] }).values,
    ).toEqual({
      fields: { title: 'Theirs' },
      body: 'A\ntheirs\nC\n',
    });
  });
});
