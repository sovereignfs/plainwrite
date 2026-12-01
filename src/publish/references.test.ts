import { describe, expect, it } from 'vitest';
import type { Field } from '../site/schema';
import { findReferences, imagesIn, rewriteImages, rewriteReferences } from './references';

describe('the references in a body', () => {
  it('finds a Markdown image and link target, plain or in angle brackets, with a title after it', () => {
    const body = 'A ![cat](../a/cat.png "A cat") and [a doc](./doc.pdf) and ![x](<my pic.png>).\n';
    expect(findReferences(body).map((found) => found.reference)).toEqual([
      '../a/cat.png',
      './doc.pdf',
      'my pic.png',
    ]);
  });

  it('finds an attribute’s address and an MDX import’s source, in either quote', () => {
    const body = `import Hero from "../../assets/hero.png"\nimport '../side.js'\n\n<img src='./a.png' alt="x" />\n<video poster="/p.jpg" />\n`;
    expect(findReferences(body).map((found) => found.reference)).toEqual([
      '../../assets/hero.png',
      '../side.js',
      './a.png',
      '/p.jpg',
    ]);
  });

  it('gives each one’s place, so that the characters at it are the reference', () => {
    const body = 'x ![a](<./b c.png>) y <img src="./d.png">';
    for (const { reference, start, end } of findReferences(body)) {
      expect(body.slice(start, end)).toBe(reference);
    }
  });

  it('finds nothing in a text with no reference, and nothing in plain parentheses', () => {
    expect(findReferences('Some words (like these) and a [bracket].\n')).toEqual([]);
    expect(findReferences('')).toEqual([]);
  });

  it('writes over each reference it is told to change and keeps every other byte, line endings included', () => {
    const body =
      'Intro\r\n\r\n![cat](../a/cat.png "t")\r\n\r\n<img src="../a/dog.png"> and ![ext](https://example.com/x.png)\r\n';
    const out = rewriteReferences(body, (reference) =>
      reference.startsWith('../a/') ? `../../b/${reference.slice(5)}` : undefined,
    );
    expect(out).toBe(
      'Intro\r\n\r\n![cat](../../b/cat.png "t")\r\n\r\n<img src="../../b/dog.png"> and ![ext](https://example.com/x.png)\r\n',
    );
    expect(rewriteReferences(body, () => undefined)).toBe(body);
    expect(rewriteReferences(body, (reference) => reference)).toBe(body);
  });
});

const FIELDS: Field[] = [
  { name: 'title', type: 'text' },
  { name: 'cover', type: 'image' },
  {
    name: 'seo',
    type: 'object',
    fields: [
      { name: 'og', type: 'image' },
      { name: 'note', type: 'text' },
    ],
  },
];

describe('the images in fields', () => {
  const values = {
    title: '../not/an-image.png',
    cover: '../a/cover.png',
    seo: { og: './og.png', note: 'x' },
  };

  it('are those of image fields, in a group too, and no text field’s', () => {
    expect(imagesIn(FIELDS, values)).toEqual([
      { path: ['cover'], reference: '../a/cover.png' },
      { path: ['seo', 'og'], reference: './og.png' },
    ]);
    expect(imagesIn(FIELDS, { cover: '' })).toEqual([]);
    expect(imagesIn(FIELDS, {})).toEqual([]);
  });

  it('are changed in a copy, and the rest is as it was', () => {
    const out = rewriteImages(FIELDS, values, (reference) => `x/${reference}`);
    expect(out).toEqual({
      title: '../not/an-image.png',
      cover: 'x/../a/cover.png',
      seo: { og: 'x/./og.png', note: 'x' },
    });
    expect(values.cover).toBe('../a/cover.png');
  });
});
