import { CONTENT_CONFIG_PATHS, parseContentConfig } from '../astro/parse';
import type { CachedReads } from '../provider/cache';
import type { Provider, TreeFile } from '../provider/types';
import { collectionOf, type Draft, draftFromAstro, siteOf } from './draft';
import { candidates, frontmatter, sharedFields } from './folders';
import { type Loaded, loadSite, SITE_FILE } from './load';
import type { Site } from './schema';

/**
 * A project's site as its repository has it at the branch's head (DESIGN.md §6.3): what `plainwrite.json` says, or a draft of one. Reads
 * are kept by commit and by file (`provider/cache.ts`), so a head that has not moved costs one call.
 */
export interface Repository {
  readonly provider: Provider;
  readonly cache: CachedReads;
  readonly branch: string;
}

/** Changed when the same file would be read differently, so that what was kept is made anew. */
const LOADER = 1;
const READER = 1;
/** Folders read when a tree is too large to list at once. */
const LIKELY = ['src', 'content'];

export type SiteState =
  | {
      readonly status: 'ready';
      readonly head: string;
      /** The file's blob, which a change to it is made against. */
      readonly sha: string;
      readonly text: string;
      readonly site: Site;
    }
  | { readonly status: 'unset'; readonly head: string }
  /** Read only, with the reasons, until the file is mended. */
  | {
      readonly status: 'invalid';
      readonly head: string;
      readonly sha: string;
      readonly text: string;
      readonly problems: Extract<Loaded, { ok: false }>['problems'];
    };

const decode = (bytes: Uint8Array) => new TextDecoder('utf-8').decode(bytes);

/** What was loaded, as this project can use it: a file for another branch than the one the project reads is not. */
function forBranch(loaded: Loaded, branch: string): Loaded {
  if (loaded.ok && loaded.site.branch !== undefined && loaded.site.branch !== branch) {
    return {
      ok: false,
      problems: [
        {
          path: 'branch',
          message: `The file says "${loaded.site.branch}", and this project reads "${branch}". Change one of them.`,
        },
      ],
    };
  }
  return loaded;
}

export const loadFor = (text: string, branch: string): Loaded => forBranch(loadSite(text), branch);

export async function readSite({ provider, cache, branch }: Repository): Promise<SiteState> {
  const head = await provider.head(branch);
  // No folder: the model is at the root, whose files every listing has, and what reads on asks for the folders it needs.
  const listing = await cache.tree(head, []);
  const file = listing.files.find((each) => each.path === SITE_FILE);
  if (!file) return { status: 'unset', head };
  const text = decode(await cache.blob(file.sha));
  const kept = await cache.made('config', file.sha, LOADER, () => Promise.resolve(loadSite(text)));
  const loaded = forBranch(kept, branch);
  return loaded.ok
    ? { status: 'ready', head, sha: file.sha, text, site: loaded.site }
    : { status: 'invalid', head, sha: file.sha, text, problems: loaded.problems };
}

/** What a content config says, if the site has one: the one file of the four there may be. */
export async function readContentConfig(cache: CachedReads, files: readonly TreeFile[]) {
  const found = files.filter((file) =>
    (CONTENT_CONFIG_PATHS as readonly string[]).includes(file.path),
  );
  const [file, ...others] = found;
  if (!file) return undefined;
  if (others.length > 0) {
    return {
      collections: [],
      notes: [
        {
          line: 0,
          message: `There are ${found.length} content configs (${found.map((each) => each.path).join(', ')}), and Astro uses one. Keep the one it uses.`,
        },
      ],
    };
  }
  return cache.made('astro', file.sha, READER, async () =>
    parseContentConfig(decode(await cache.blob(file.sha)), file.path),
  );
}

/** A first model for a branch at a commit: from its content config, and where that gives nothing, from its folders. */
export async function draftSite(
  { cache, branch }: Repository,
  head: string,
  schemaUrl: string,
): Promise<Draft> {
  const listing = await cache.tree(head, LIKELY);
  const paths = listing.files.map((file) => file.path);
  const astro = await readContentConfig(cache, listing.files);
  if (astro) {
    const draft = draftFromAstro(astro, branch, paths, schemaUrl);
    if (draft.site.collections.length > 0) return draft;
  }
  const collections = [];
  // One file at a time, and few of them: each is a request on the owner's token.
  for (const candidate of candidates(listing.files)) {
    const entries: Record<string, unknown>[] = [];
    for (const sample of candidate.samples) {
      const matter = frontmatter(decode(await cache.blob(sample.sha)));
      if (matter) entries.push(matter);
    }
    collections.push(
      collectionOf(
        candidate.name,
        candidate.folder,
        undefined,
        sharedFields(entries),
        candidate.format,
      ),
    );
  }
  return {
    site: siteOf(branch, paths, collections, schemaUrl),
    notes: [
      ...(astro?.notes ?? []),
      {
        line: 0,
        message:
          collections.length > 0
            ? 'Drafted from the folders of Markdown files, and the frontmatter their entries share.'
            : 'No folder of Markdown files was found: write the collections here.',
      },
    ],
  };
}
