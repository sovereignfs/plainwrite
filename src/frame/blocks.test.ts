import { describe, expect, it } from 'vitest';
import { homeBlocks, projectBlocks, withActive } from './blocks';

const BLOG = { name: 'blog', label: 'Blog' };
const place = (role: 'owner' | 'editor' | 'contributor') => ({
  id: 'p 1',
  name: 'Field notes',
  role,
});
const labels = (blocks: ReturnType<typeof projectBlocks>) =>
  blocks.flatMap((b) => b.items.map((i) => i.label));

describe('the sidebar of home', () => {
  it('lists the person’s projects and offers a new one', () => {
    const blocks = homeBlocks([place('owner'), { id: 'p2', name: 'Other', role: 'contributor' }]);
    expect(blocks[1]?.items.map((item) => [item.label, item.href])).toEqual([
      ['Field notes', '/projects/p%201'],
      ['Other', '/projects/p2'],
    ]);
    expect(blocks[1]?.action).toEqual({ label: 'New project', href: '/projects/new' });
  });
});

describe('the sidebar of a project', () => {
  it('lists its collections, drafts, media and history, and for the owner its settings', () => {
    const owner = projectBlocks({
      project: place('owner'),
      collections: [BLOG],
      drafts: 0,
      ready: 0,
    });
    expect(labels(owner)).toEqual([
      'Home',
      'Field notes',
      'Blog',
      'Drafts',
      'Media',
      'History',
      'Settings',
    ]);
  });

  it('starts with Home, the same place by the same name as on home, and has no other way there', () => {
    const blocks = projectBlocks({
      project: place('contributor'),
      collections: undefined,
      drafts: 0,
      ready: 0,
    });
    expect(blocks[0]).toEqual(homeBlocks([])[0]);
    expect(blocks.flatMap((block) => block.items).filter((item) => item.href === '/')).toEqual([
      { id: 'home', label: 'Home', href: '/', icon: 'house' },
    ]);
  });

  it('shows an editor their own token in place of settings, and a contributor neither', () => {
    expect(
      labels(projectBlocks({ project: place('editor'), collections: [BLOG], drafts: 0, ready: 0 })),
    ).toContain('Your GitHub token');
    const contributor = labels(
      projectBlocks({ project: place('contributor'), collections: [BLOG], drafts: 0, ready: 0 }),
    );
    expect(contributor).not.toContain('Settings');
    expect(contributor).not.toContain('Your GitHub token');
  });

  it('counts the drafts and says how many are ready', () => {
    const drafts = (n: number, ready: number) =>
      projectBlocks({ project: place('owner'), collections: [], drafts: n, ready })
        .flatMap((b) => b.items)
        .find((i) => i.id === 'drafts');
    expect(drafts(0, 0)?.count).toBeUndefined();
    expect(drafts(3, 0)?.count).toBe('3');
    expect(drafts(3, 2)?.count).toBe('2 ready · 3');
  });

  it('leaves the collections out where the model could not be read, and keeps the rest', () => {
    const blocks = projectBlocks({
      project: place('owner'),
      collections: undefined,
      drafts: 0,
      ready: 0,
    });
    expect(blocks.some((block) => block.id === 'collections')).toBe(false);
    expect(labels(blocks)).toContain('Drafts');
  });

  it('puts a collection’s name in its address, made safe', () => {
    const blocks = projectBlocks({
      project: place('owner'),
      collections: [{ name: 'a b', label: 'A' }],
      drafts: 0,
      ready: 0,
    });
    const collections = blocks.find((block) => block.id === 'collections');
    expect(collections?.items[0]?.href).toBe('/projects/p%201/collections/a%20b');
  });
});

describe('which place is the page', () => {
  const blocks = projectBlocks({
    project: place('owner'),
    collections: [BLOG],
    drafts: 1,
    ready: 0,
  });
  const active = (pathname: string) =>
    withActive(blocks, pathname)
      .flatMap((block) => block.items)
      .filter((item) => item.active)
      .map((item) => item.label);

  it('is the longest place that is the page’s address or a parent of it', () => {
    expect(active('/projects/p%201')).toEqual(['Field notes']);
    expect(active('/projects/p%201/collections/blog')).toEqual(['Blog']);
    expect(active('/projects/p%201/drafts/abc/conflict')).toEqual(['Drafts']);
    expect(active('/projects/p%201/settings/members')).toEqual(['Settings']);
  });

  it('is Home on home only, never on a page of the project', () => {
    expect(active('/')).toEqual(['Home']);
    expect(active('/projects/p%201/media')).toEqual(['Media']);
  });

  it('is none where the page is no place of the project', () => {
    expect(active('/account')).toEqual([]);
    expect(active('/projects/p%2010')).toEqual([]);
  });
});
