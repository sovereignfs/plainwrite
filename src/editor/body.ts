import { checkMarkdownRoundTrip, describeMarkdownIssue } from '@sovereignfs/ui/markdown';
import type { LibraryItem } from '../media/library';
import { pathReferredTo } from '../media/reference';

/**
 * **What opening an entry's body decides** (DESIGN.md §7.3, §7.4). A Markdown body opens in the rich editor only if the editor can hold it
 * without changing a byte (`checkMarkdownRoundTrip`, the design system's own check, which parses and serialises); otherwise it opens in the
 * Markdown view, and the rich view is read only, with the reasons. An MDX body always opens in the source editor, as text, with no rich
 * view: its components and imports are never parsed here. **Nothing about a body is written unless the person edited it:** the editor is
 * given the body as it is and gives back a text only when they change it. Pure and server-safe, so a page asks it while it renders.
 */
export type BodyFormat = 'md' | 'mdx';

export interface BodyOpening {
  /** The editor the body opens in. */
  readonly editor: 'rich' | 'markdown' | 'source';
  /** Why the rich view is read only, in words, for a Markdown body that opens in the Markdown view. */
  readonly reasons: readonly string[];
}

/** How many reasons are said: the rest are "and more". */
const MOST_REASONS = 5;

export function openBody(body: string, format: BodyFormat): BodyOpening {
  if (format === 'mdx') return { editor: 'source', reasons: [] };
  const { editable, issues } = checkMarkdownRoundTrip(body);
  if (editable) return { editor: 'rich', reasons: [] };
  const reasons = issues.slice(0, MOST_REASONS).map(describeMarkdownIssue);
  if (issues.length > MOST_REASONS) reasons.push(`And ${issues.length - MOST_REASONS} more.`);
  return { editor: 'markdown', reasons };
}

/**
 * The address the editor previews an image with, for the source the body gives it: the library's file that the source refers to from the
 * entry's path, served by the project's media route (`app/projects/[projectId]/media/[sha]`). Nothing for a source that is not a library
 * file, so the editor shows its description and loads nothing.
 */
export function imageSource(
  projectId: string,
  library: readonly LibraryItem[],
  entryPath: string,
): (source: string) => string | null {
  const byPath = new Map(library.map((item) => [item.path, item.sha]));
  return (source) => {
    const path = pathReferredTo(source, entryPath);
    const sha = path === undefined ? undefined : byPath.get(path);
    return sha === undefined
      ? null
      : `/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(sha)}`;
  };
}

/** Markdown for an image of the library, to put at the end of a body: a blank line between, and the file's name as its description. */
export function imageMarkdown(body: string, reference: string, name: string): string {
  const alt = name
    .replace(/\.[^.]+$/u, '')
    .replace(/[-_]+/gu, ' ')
    .replace(/[[\]\\]/gu, '');
  const line = `![${alt}](${/[\s()]/u.test(reference) ? `<${reference}>` : reference})`;
  const ending = body.includes('\r\n') ? '\r\n' : '\n';
  if (body === '') return `${line}${ending}`;
  const trailing = /(\r?\n)*$/u.exec(body)?.[0].length ?? 0;
  const gap = Math.max(0, 2 * ending.length - trailing);
  return `${body}${ending.repeat(gap / ending.length)}${line}${ending}`;
}
