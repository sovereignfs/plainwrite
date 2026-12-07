import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * **Nothing the design system owns is forked** (DESIGN.md §14, §5.3). Plainwrite's frame is `@sovereignfs/ui`'s `AppFrame` and `Header`, and its
 * screens differ only in what is drawn: the same addresses and the same data at every width, in the same shell. Each rule below is a piece of that
 * ownership which drift would quietly take back — a width asked for in the app, a page drawing its own header, the shell's own names restated in the
 * app's CSS so the frame no longer owns them, or the design system's internals styled from here instead of its tokens used.
 *
 * Shopper keeps the same guard, with its own allowlists (`src/ui/no-fork.test.ts`). Plainwrite's are shorter: it has no screen yet that draws
 * differently by width, because the frame is what does the drawing.
 */
const ROOT = path.resolve(import.meta.dirname, '../..');

function walk(folder: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(path.join(ROOT, folder))) {
    const relative = path.posix.join(folder, name);
    const where = path.join(ROOT, relative);
    if (statSync(where).isDirectory()) out.push(...walk(relative));
    else if (/\.(ts|tsx|css)$/.test(name)) out.push(relative);
  }
  return out;
}

const files = [...walk('src'), ...walk('app')];
const source = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');
/** A test that names a thing is allowed to: it is the rule, not the breaking of it. */
const code = (file: string) => !/\.test\.tsx?$/.test(file);
const named = (where: string[], what: RegExp) => where.filter((file) => what.test(source(file)));

/** What a file takes from the design system, by name: only what it imports, not what its comments say. */
const takenFrom = (file: string, from: string) =>
  [
    ...source(file).matchAll(
      new RegExp(`import\\s+(?:type\\s+)?\\{([^}]*)\\}\\s+from\\s+'${from}'`, 'g'),
    ),
  ].flatMap((clause) =>
    clause[1].split(',').map(
      (word) =>
        word
          .replace(/^type\s+/, '')
          .trim()
          .split(/\s+as\s+/)[0],
    ),
  );

describe('the frame', () => {
  const inApp = files.filter((file) => file.startsWith('app/'));

  it('is the only place the app draws the shell: nothing in app/ builds a header, a sidebar or a frame of its own', () => {
    // A page that drew its own header would be a page the frame does not know, at a width the frame did not choose.
    const drawing = inApp.filter((file) =>
      takenFrom(file, '@sovereignfs\\/ui').some((name) =>
        ['AppFrame', 'AppSidebar', 'Header', 'MobileHeader', 'MobileFooter', 'Drawer'].includes(
          name,
        ),
      ),
    );
    expect(drawing).toEqual([]);
  });

  it("draws every page's body at one width: no page in app/ opens a <main> of its own, but each is the frame's Page", () => {
    // A page's own <main> took the width of its own class, which is how the home came to be wider than the rest. `Page` is the design system's
    // container at the launcher's width, for every page alike.
    const opening = inApp.filter((file) => code(file) && /<main\b/.test(source(file)));
    expect(opening).toEqual([]);
  });

  it('owns the shell root and the heights an overlay stops below: no other file restates them', () => {
    const frameOwns = [
      'src/frame/Frame.tsx',
      'src/frame/PlainFrame.tsx',
      'src/frame/PlainFrame.module.css',
    ];
    const restated = named(
      files.filter((file) => code(file) && !frameOwns.includes(file)),
      /sv-app-shell|--sv-shell-header-height|--sv-shell-footer-height|--sv-dialog-inset-top/,
    );
    expect(restated).toEqual([]);
  });
});

describe('a width', () => {
  it('is asked for nowhere in the app, since what differs by it is what the frame draws', () => {
    // `useIsMobile`, `matchMedia` and `innerWidth` are the frame's. A page that asked would offer another width its places, or its data, at.
    expect(
      named(files.filter(code), /\b(useIsMobile|matchMedia|innerWidth|screen\.width)\b/),
    ).toEqual([]);
  });

  it("is asked for in the app's CSS only by a layout of the app's own, which is said here", () => {
    // Today one: the entry's two columns (DESIGN.md §14 — form beside body on a desktop, stacked on a phone), which is the app's layout and not the
    // frame's. A new one belongs in a module of the screen that has it, and is written here, where someone reads whether it is a layout at all.
    const sheets = files.filter((file) => file.endsWith('.css'));
    // A query by width, not by motion or by scheme: those ask about the device, and may be asked anywhere.
    expect(named(sheets, /@media[^{]*\(\s*(min|max)-width/)).toEqual(['app/globals.css']);
  });
});

describe('the design system', () => {
  it('is used through its tokens: no CSS of the app reaches for its internals', () => {
    // `.sv-*` is what the package builds its components from. Reaching past it forks a style that then breaks under a version nobody chose.
    const reaching = named(
      files.filter((file) => file.endsWith('.css') && code(file)),
      /\.sv-[a-z]/,
    );
    expect(reaching).toEqual([]);
  });
});
