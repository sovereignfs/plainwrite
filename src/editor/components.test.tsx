import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { LibraryItem } from '../media/library';
import { BodyEditor } from './body-editor';
import { LibraryPicker } from './library-picker';

// The picker's upload is an action that reaches the server; a page renders it without calling it.
vi.mock('@/app/projects/media-actions', () => ({ uploadMediaAction: () => Promise.resolve(null) }));

const ITEMS: LibraryItem[] = [
  { path: 'src/assets/a.png', name: 'a.png', sha: 'a'.repeat(40), size: 10, state: 'on-site' },
  { path: 'src/assets/b.png', name: 'b.png', sha: 'b'.repeat(40), size: 10, state: 'not-on-site' },
  { path: 'src/assets/c.png', name: 'c.png', sha: 'c'.repeat(40), size: 10, state: 'differs' },
];

describe('the body editor', () => {
  it('shows an MDX body as source, a text area with the text in it, and no rich editor', () => {
    const html = renderToStaticMarkup(
      <BodyEditor
        value={'import X from "./x.astro"\n\n<X />\n'}
        onChange={() => undefined}
        format="mdx"
        label="Body"
      />,
    );
    expect(html).toContain('<textarea');
    expect(html).toContain('import X from');
    expect(html).not.toContain('Rich');
  });

  it('says why a Markdown body opens as Markdown, with the lines', () => {
    const html = renderToStaticMarkup(
      <BodyEditor
        value={'Text\n\n<div>raw</div>\n'}
        onChange={() => undefined}
        format="md"
        label="Body"
      />,
    );
    expect(html).toContain('edited as Markdown');
    expect(html).toContain('Line 3: Raw HTML.');
  });

  it('says nothing of reasons for a body the rich editor holds', () => {
    const html = renderToStaticMarkup(
      <BodyEditor
        value={'# Title\n\nText\n'}
        onChange={() => undefined}
        format="md"
        label="Body"
      />,
    );
    expect(html).not.toContain('edited as Markdown');
  });
});

describe('the library picker', () => {
  it('draws each file from the project’s own media route, and says whether it is on the site', () => {
    const html = renderToStaticMarkup(
      <LibraryPicker projectId="p1" items={ITEMS} canUpload={false} />,
    );
    expect(html).toContain(`src="/projects/p1/media/${'a'.repeat(40)}"`);
    expect(html).toContain('On the site');
    expect(html).toContain('Not on the site yet');
    expect(html).toContain('The site has another file here');
    expect(html).not.toContain('github');
  });

  it('offers an upload only to those who may, and none otherwise', () => {
    const can = renderToStaticMarkup(
      <LibraryPicker
        projectId="p1"
        items={ITEMS}
        canUpload
        placement={{ collection: 'blog', entry: 'post' }}
      />,
    );
    expect(can).toContain('type="file"');
    expect(can).toContain('name="collection" value="blog"');
    expect(can).toContain('name="entry" value="post"');
    const cannot = renderToStaticMarkup(
      <LibraryPicker projectId="p1" items={ITEMS} canUpload={false} />,
    );
    expect(cannot).not.toContain('type="file"');
  });

  it('says an empty library is empty, and who can fill it', () => {
    expect(
      renderToStaticMarkup(<LibraryPicker projectId="p1" items={[]} canUpload={false} />),
    ).toContain('An editor can add some.');
  });

  it('lets a file be chosen when asked to, naming it for a screen reader', () => {
    const html = renderToStaticMarkup(
      <LibraryPicker projectId="p1" items={ITEMS} canUpload={false} onPick={() => undefined} />,
    );
    expect(html).toContain('<span class="sr-only">a.png</span>');
  });
});
