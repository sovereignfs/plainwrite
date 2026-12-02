import { describe, expect, it } from 'vitest';
import { ENTRY_IDS } from '../testing/astro/fixtures';
import { githubSlug } from './github-slug';
import { pathId, slugId } from './id';

describe('an entry’s id', () => {
  it.each(ENTRY_IDS)('is what Astro built for $path', ({ path, slug, id }) => {
    expect(slugId(slug) ?? pathId(path)).toBe(id);
  });

  it.each<[string, string]>([
    // Only a trailing /index goes, once, however it is written.
    ['index.md', 'index'],
    ['Nested/INDEX.md', 'nested'],
    ['a/index/index.mdx', 'a/index'],
    ['index/post.md', 'index/post'],
    ['a/indexes.md', 'a/indexes'],
    // One extension, and the rest of a name's dots go as any punctuation does.
    ['v1.2 Notes/Release 2.0.md', 'v12-notes/release-20'],
    ['archive.old.md', 'archiveold'],
    // Each space its own hyphen; punctuation and symbols go, letters of any script stay.
    ['Two  spaces.md', 'two--spaces'],
    ['Hello, World! (draft) #1.md', 'hello-world-draft-1'],
    ['Crème Brûlée – ½ price.md', 'crème-brûlée---price'],
    ['Привет non-latin 你好.md', 'привет-non-latin-你好'],
    ['😄 emoji.md', '-emoji'],
    ['Theme Guide-zh.md', 'theme-guide-zh'],
    ['_drafts/Under_Score.md', '_drafts/under_score'],
  ])('is made from the path %s', (file, id) => {
    expect(pathId(file)).toBe(id);
  });

  // github-slugger's own examples, from its README.
  it.each<[string, string]>([
    ['foo', 'foo'],
    ['Привет non-latin 你好', 'привет-non-latin-你好'],
    ['😄 emoji', '-emoji'],
    ['foo bar baz', 'foo-bar-baz'],
  ])('slugs %s as github-slugger does', (value, slugged) => {
    expect(githubSlug(value)).toBe(slugged);
    // The same again: nothing is remembered between names.
    expect(githubSlug(value)).toBe(slugged);
  });

  it.each<[unknown, string]>([
    ['custom/My-Slug', 'custom/My-Slug'],
    [' As Written/index ', ' As Written/index '],
    [2024, '2024'],
    [true, 'true'],
    [['a', 'b'], 'a,b'],
  ])('takes the slug %j as it is, as text', (slug, id) => {
    expect(slugId(slug)).toBe(id);
  });

  it.each([undefined, null, '', 0, false, Number.NaN])('takes no id from the slug %s', (slug) => {
    expect(slugId(slug)).toBeUndefined();
  });

  it('takes none from a slug that cannot be made text, and does not fail', () => {
    expect(slugId({ toString: 'not a function' })).toBeUndefined();
  });
});
