import type { AppSidebarBlock } from '@sovereignfs/ui';
import { may, type Role } from '../access/membership';

/**
 * **The sidebar's places** (DESIGN.md §14), as data: _Home_ first on every page, then home lists the person's projects, and a project lists its
 * collections, its drafts (with how many are ready), its media, its history and, for its owner, its settings. Pure, so a test reads what a role is shown; which place is the
 * page shown is marked in the browser (`withActive`), where the address is, since a layout is not drawn again when a person moves between pages.
 */
export interface ProjectPlace {
  readonly id: string;
  readonly name: string;
  readonly role: Role;
}

export interface CollectionPlace {
  readonly name: string;
  readonly label: string;
}

const enc = encodeURIComponent;

/** The way home, first in every sidebar: the same place, by the same name, whether the page is home or deep in a project. */
const HOME: AppSidebarBlock = {
  id: 'home',
  items: [{ id: 'home', label: 'Home', href: '/', icon: 'house' }],
};

export function homeBlocks(projects: readonly ProjectPlace[]): AppSidebarBlock[] {
  return [
    HOME,
    {
      id: 'projects',
      heading: 'Projects',
      items: projects.map((project) => ({
        id: project.id,
        label: project.name,
        href: `/projects/${enc(project.id)}`,
        icon: 'folder' as const,
      })),
      action: { label: 'New project', href: '/projects/new' },
    },
  ];
}

export interface ProjectBlocks {
  readonly project: ProjectPlace;
  /** `undefined` where the model could not be read: the places that do not need it are still shown. */
  readonly collections: readonly CollectionPlace[] | undefined;
  readonly drafts: number;
  readonly ready: number;
}

export function projectBlocks({
  project,
  collections,
  drafts,
  ready,
}: ProjectBlocks): AppSidebarBlock[] {
  const base = `/projects/${enc(project.id)}`;
  const blocks: AppSidebarBlock[] = [
    HOME,
    {
      id: 'project',
      items: [{ id: 'project', label: project.name, href: base, icon: 'folder-open' }],
    },
  ];
  if (collections && collections.length > 0) {
    blocks.push({
      id: 'collections',
      heading: 'Collections',
      items: collections.map((collection) => ({
        id: `collection-${collection.name}`,
        label: collection.label,
        href: `${base}/collections/${enc(collection.name)}`,
        icon: 'file-text' as const,
      })),
    });
  }
  const places: AppSidebarBlock['items'] = [
    {
      id: 'drafts',
      label: 'Drafts',
      href: `${base}/drafts`,
      icon: 'notebook-pen',
      ...(drafts > 0 ? { count: ready > 0 ? `${ready} ready · ${drafts}` : String(drafts) } : {}),
    },
    { id: 'media', label: 'Media', href: `${base}/media`, icon: 'image' },
    { id: 'history', label: 'History', href: `${base}/history`, icon: 'history' },
  ];
  if (may(project.role, 'manage')) {
    places.push({ id: 'settings', label: 'Settings', href: `${base}/settings`, icon: 'settings' });
  } else if (may(project.role, 'publish')) {
    places.push({ id: 'token', label: 'Your GitHub token', href: `${base}/token`, icon: 'lock' });
  }
  blocks.push({ id: 'places', items: places });
  return blocks;
}

/**
 * Marks the place that is the page shown: the one whose address is the page's or a parent of it, the longest such, so that a project's own
 * address does not light up for every page under it.
 */
export function withActive(
  blocks: readonly AppSidebarBlock[],
  pathname: string,
): AppSidebarBlock[] {
  const hrefs = blocks.flatMap((block) => block.items.map((item) => item.href ?? ''));
  const covers = (href: string) =>
    href !== '' && (pathname === href || pathname.startsWith(`${href}/`));
  const best = hrefs.filter(covers).sort((a, b) => b.length - a.length)[0];
  return blocks.map((block) => ({
    ...block,
    items: block.items.map((item) => ({
      ...item,
      active: item.href !== undefined && item.href === best,
    })),
  }));
}
