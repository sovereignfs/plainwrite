import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { splitEntry } from '../entries/file';
import type { LibraryItem } from '../media/library';
import { imageMarkdown, imageSource, openBody } from './body';

/**
 * **The body editor opens what it can hold, and tells why not** (DESIGN.md §7.3): every Markdown body of the corpus of real Astro entries
 * (`src/testing/corpus/`, task 6.2) is judged by the design system's own round-trip check, and those it can hold open in the rich editor
 * and the others in the Markdown view with a reason, and an MDX body always as source.
 */
const CORPUS = fileURLToPath(new URL('../testing/corpus/', import.meta.url));
interface Source {
  folder: string;
  entries: { path: string }[];
}
const sources = JSON.parse(readFileSync(join(CORPUS, 'sources.json'), 'utf8')) as Source[];
const entries = sources.flatMap((source) =>
  source.entries.map((file) => ({
    name: `${source.folder}/${file.path}`,
    mdx: file.path.endsWith('.mdx'),
  })),
);
const bodyOf = (name: string) =>
  splitEntry(
    new TextDecoder('utf-8', { ignoreBOM: true }).decode(readFileSync(join(CORPUS, 'files', name))),
  ).body;

describe('opening the bodies of the corpus', () => {
  const opened = entries.map((entry) => ({
    ...entry,
    body: bodyOf(entry.name),
  }));

  it('opens every Markdown body in the rich editor or, with reasons, in the Markdown view', () => {
    const markdown = opened.filter((entry) => !entry.mdx);
    expect(markdown.length).toBeGreaterThan(20);
    for (const entry of markdown) {
      const opening = openBody(entry.body, 'md');
      if (opening.editor === 'rich') expect(opening.reasons, entry.name).toEqual([]);
      else {
        expect(opening.editor, entry.name).toBe('markdown');
        expect(opening.reasons.length, entry.name).toBeGreaterThan(0);
        for (const reason of opening.reasons)
          expect(reason).toMatch(/^(Line \d+: .+\.|And \d+ more\.)$/);
      }
    }
  });

  it('is not the same for all of them: some are held, and some are not', () => {
    const editors = new Set(
      opened.filter((entry) => !entry.mdx).map((e) => openBody(e.body, 'md').editor),
    );
    expect(editors).toEqual(new Set(['rich', 'markdown']));
  });

  it('opens an MDX body as source, whatever it holds, and never judges it', () => {
    for (const entry of opened.filter((each) => each.mdx)) {
      expect(openBody(entry.body, 'mdx'), entry.name).toEqual({ editor: 'source', reasons: [] });
    }
    expect(openBody('import X from "./x.astro"\n\n<X />\n', 'mdx').editor).toBe('source');
  });

  it('is decided by the body alone, so the same text always opens the same way', () => {
    for (const entry of opened.slice(0, 30)) {
      expect(openBody(entry.body, 'md')).toEqual(openBody(entry.body, 'md'));
    }
  });
});

describe('what the rich editor refuses', () => {
  it('sends raw HTML, a footnote and a reference-style link to the Markdown view, naming the line', () => {
    expect(openBody('Hello\n\n<div class="x">raw</div>\n', 'md')).toMatchObject({
      editor: 'markdown',
      reasons: ['Line 3: Raw HTML.'],
    });
    expect(openBody('A footnote[^1].\n\n[^1]: Here.\n', 'md').editor).toBe('markdown');
    expect(openBody('See [the docs][1].\n\n[1]: https://example.com\n', 'md').editor).toBe(
      'markdown',
    );
  });

  it('holds plain Markdown, and an empty body', () => {
    expect(
      openBody('# Title\n\nSome *emphasis* and a [link](https://example.com).\n', 'md'),
    ).toEqual({
      editor: 'rich',
      reasons: [],
    });
    expect(openBody('', 'md').editor).toBe('rich');
  });

  it('says only the first few reasons and counts the rest', () => {
    const html = Array.from({ length: 12 }, (_, n) => `<p>${n}</p>\n`).join('\n');
    const opening = openBody(html, 'md');
    expect(opening.editor).toBe('markdown');
    expect(opening.reasons).toHaveLength(6);
    expect(opening.reasons.at(-1)).toMatch(/^And \d+ more\.$/);
  });
});

const ITEMS: LibraryItem[] = [
  {
    path: 'src/assets/blog/post/a.png',
    name: 'a.png',
    sha: 'a'.repeat(40),
    size: 1,
    state: 'on-site',
  },
  { path: 'public/media/b.png', name: 'b.png', sha: 'b'.repeat(40), size: 1, state: 'not-on-site' },
];

describe('previewing an image the body names', () => {
  const src = imageSource('project 1', ITEMS, 'src/content/blog/post.md');

  it('is the media route of the library file the source refers to, from the entry’s folder', () => {
    expect(src('../../assets/blog/post/a.png')).toBe(
      `/projects/project%201/media/${'a'.repeat(40)}`,
    );
    expect(src('/media/b.png')).toBe(`/projects/project%201/media/${'b'.repeat(40)}`);
  });

  it('loads nothing for an address, a file that is not in the library, or a path out of the repository', () => {
    expect(src('https://example.com/a.png')).toBeNull();
    expect(src('../../assets/blog/post/other.png')).toBeNull();
    expect(src('../../../../../../a.png')).toBeNull();
    expect(src('')).toBeNull();
  });
});

describe('putting a library image in a body', () => {
  it('adds it after a blank line, in the body’s own line endings, with the file’s name for its description', () => {
    expect(imageMarkdown('Text\n', '../a/my-photo.png', 'my-photo.png')).toBe(
      'Text\n\n![my photo](../a/my-photo.png)\n',
    );
    expect(imageMarkdown('Text\r\n\r\n', './a.png', 'a.png')).toBe('Text\r\n\r\n![a](./a.png)\r\n');
    expect(imageMarkdown('Text', './a.png', 'a.png')).toBe('Text\n\n![a](./a.png)\n');
    expect(imageMarkdown('', './a.png', 'a.png')).toBe('![a](./a.png)\n');
  });

  it('writes a reference with a space or a bracket so that Markdown still reads it as one', () => {
    expect(imageMarkdown('', './my photo.png', 'x.png')).toBe('![x](<./my photo.png>)\n');
    expect(imageMarkdown('', '[x].png', 'a.png')).toBe('![a]([x].png)\n');
  });
});
