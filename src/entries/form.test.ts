import { describe, expect, it } from 'vitest';
import type { Field } from '../site/schema';
import { currentValues, editsOf, initialControls, problemsByPath, sameControl } from './form';

const FIELDS: Field[] = [
  { name: 'title', type: 'text' },
  { name: 'views', type: 'number' },
  { name: 'draft', type: 'boolean' },
  { name: 'date', type: 'date' },
  { name: 'at', type: 'date', time: true },
  { name: 'tags', type: 'select', options: ['a', 'b', 'c'], multiple: true },
  { name: 'kind', type: 'select', options: ['post', 'note'] },
  { name: 'scores', type: 'list', of: 'number' },
  { name: 'cover', type: 'image' },
  { name: 'author', type: 'reference', collection: 'authors' },
  { name: 'secret', type: 'text', hidden: true },
  {
    name: 'seo',
    type: 'object',
    fields: [
      { name: 'description', type: 'text' },
      { name: 'canonical', type: 'text' },
      { name: 'robots', type: 'text', hidden: true },
    ],
  },
];

const VALUES = {
  title: 'Hello',
  views: 3,
  draft: true,
  date: '2026-11-30',
  at: '2026-11-30T09:15:00Z',
  tags: ['c', 'a'],
  kind: 'post',
  scores: [1, 2],
  cover: '/img/a.png',
  author: 'ada',
  secret: 'kept',
  seo: { description: 'About', canonical: 'https://x.test/', robots: 'noindex', extra: 1 },
  unmodelled: 'kept too',
};

const controls = () => initialControls(FIELDS, VALUES) as Record<string, unknown>;

describe('the field form', () => {
  it('starts each control where the file has the value, hidden fields left out', () => {
    expect(initialControls(FIELDS, VALUES)).toEqual({
      title: 'Hello',
      views: '3',
      draft: true,
      date: '2026-11-30',
      at: '2026-11-30T09:15',
      tags: ['a', 'c'],
      kind: 'post',
      scores: ['1', '2'],
      cover: '/img/a.png',
      author: 'ada',
      seo: { description: 'About', canonical: 'https://x.test/' },
    });
  });

  it('gives back nothing when nothing changed, and the values as they were', () => {
    expect(editsOf(FIELDS, VALUES, initialControls(FIELDS, VALUES))).toEqual({});
    expect(currentValues(FIELDS, VALUES, initialControls(FIELDS, VALUES))).toEqual({
      ...VALUES,
      tags: ['a', 'c'],
      at: '2026-11-30T09:15',
    });
  });

  it('gives back only the field that changed', () => {
    const edits = editsOf(FIELDS, VALUES, { ...controls(), title: 'Bye', views: '7' } as never);
    expect(edits).toEqual({ title: 'Bye', views: 7 });
  });

  it('names an emptied field with undefined, and leaves it out of the current values', () => {
    const emptied = { ...controls(), title: '', tags: [], scores: [] } as never;
    const edits = editsOf(FIELDS, VALUES, emptied);
    expect(Object.keys(edits).sort()).toEqual(['scores', 'tags', 'title']);
    expect(Object.values(edits).every((one) => one === undefined)).toBe(true);
    const current = currentValues(FIELDS, VALUES, emptied);
    expect('title' in current).toBe(false);
    expect('tags' in current).toBe(false);
    expect('scores' in current).toBe(false);
  });

  it('removes a field emptied inside a group, keeping what the group does not show', () => {
    const emptied = {
      ...controls(),
      seo: { description: '', canonical: 'https://x.test/' },
    } as never;
    const group = { canonical: 'https://x.test/', robots: 'noindex', extra: 1 };
    expect(editsOf(FIELDS, VALUES, emptied)).toEqual({ seo: group });
    expect(currentValues(FIELDS, VALUES, emptied).seo).toEqual(group);
  });

  it('gives a changed group back whole, what it does not show included', () => {
    const changed = {
      ...controls(),
      seo: { description: 'New', canonical: 'https://x.test/' },
    } as never;
    expect(editsOf(FIELDS, VALUES, changed)).toEqual({
      seo: { description: 'New', canonical: 'https://x.test/', robots: 'noindex', extra: 1 },
    });
  });

  it('keeps hidden and unmodelled fields through any save', () => {
    const changed = { ...controls(), title: '' } as never;
    const current = currentValues(FIELDS, VALUES, changed);
    expect(current.secret).toBe('kept');
    expect(current.unmodelled).toBe('kept too');
    const edits = editsOf(FIELDS, VALUES, changed);
    expect('secret' in edits).toBe(false);
    expect('unmodelled' in edits).toBe(false);
  });

  it('says a number its box cannot be as it is, for the validator to refuse', () => {
    expect(editsOf(FIELDS, VALUES, { ...controls(), views: 'many' } as never)).toEqual({
      views: 'many',
    });
  });

  it('compares controls by what they hold', () => {
    expect(sameControl(['a'], ['a'])).toBe(true);
    expect(sameControl(['a'], ['b'])).toBe(false);
    expect(sameControl({ x: '' }, {})).toBe(true);
    expect(sameControl(true, 'true')).toBe(false);
  });

  it('keeps the first problem said of each path', () => {
    expect(
      problemsByPath([
        { path: ['seo', 'description'], message: 'first' },
        { path: ['seo', 'description'], message: 'second' },
      ] as never),
    ).toEqual({ 'seo/description': 'first' });
  });
});
