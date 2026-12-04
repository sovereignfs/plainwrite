import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { app, markOf } from './brand';

/**
 * **The app's name, said once** (DESIGN.md §14): `src/brand.ts` is where it is written, and everything that shows it reads it from there —
 * the header's wordmark, a page title, the manifest, the install prompts, what core and GitHub are told. As Shopper's `src/site.ts` holds
 * the name and the places that show it are checked against the design, these tests hold the two ways this app's name drifts: a file giving
 * the name in a slot of its own, and the name in one place and a different one in another.
 */
const root = (name: string) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const read = (name: string) => readFileSync(root(name), 'utf8');

/**
 * A place where **the value is the name**: an attribute or property whose whole value is it, the literal used as a value, or a word on its
 * own in the page. A sentence that happens to name the app (`Astro and Plainwrite differ`) is not one of these: prose is written, not read
 * from a constant, and reads oddly when it is.
 */
const NAMES_THE_APP =
  /(?:name|appName|instanceName|rpName|title|label|alt)\s*[:=]\s*["']Plainwrite["']|["']Plainwrite["']\s*\.|>\s*Plainwrite\s*[{<]/;

/** The files under `app/` and `src/` that are code and not a test of it, with their comment lines taken out. */
function codeLines(): { file: string; line: string }[] {
  const found: { file: string; line: string }[] = [];
  const walk = (folder: string) => {
    for (const name of readdirSync(root(folder))) {
      const relative = path.posix.join(folder, name);
      if (statSync(root(relative)).isDirectory()) walk(relative);
      else if (/\.(ts|tsx)$/.test(name) && !name.includes('.test.')) {
        const text = read(relative)
          .split('\n')
          .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line));
        for (const line of text) found.push({ file: relative, line });
      }
    }
  };
  walk('app');
  walk('src');
  return found;
}

describe('the app’s name', () => {
  it('is written once: no other file gives it in a slot of its own', () => {
    const offenders = codeLines()
      .filter(({ file }) => file !== 'src/brand.ts')
      .filter(({ line }) => NAMES_THE_APP.test(line))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it('is what the manifest an instance reads and the package both carry', () => {
    expect(JSON.parse(read('sovereign.manifest.json')).name).toBe(app.name);
    expect(JSON.parse(read('sovereign.manifest.json')).description).toBe(app.description);
    expect(JSON.parse(read('package.json')).description).toBe(app.description);
  });

  it('comes before every page title, as the suite has it', () => {
    // `%s · Plainwrite`: the page's own name first, the app's after (`app/layout.tsx`).
    expect(read('app/layout.tsx')).toMatch(/template: `%s · \$\{app\.name\}`/);
  });
});

describe('the wordmark', () => {
  it('is the name in lower case with a dot after it, as every app of the suite writes it', () => {
    expect(app.mark).toBe(markOf(app.name));
    expect(app.mark).toBe('plainwrite.');
    // The proper name keeps its capitals: only the mark is lowercase, and the mark is never a sentence's subject.
    expect(app.name).toBe('Plainwrite');
  });

  it('is drawn by the frame, and its style is the suite’s block, not a style of this app’s own', () => {
    const frame = read('src/frame/Frame.tsx');
    expect(frame).toContain('<Wordmark />');
    // One rule for the whole site must not hold the frame's mark: it is the frame's own module (Shopper's `src/frame/Wordmark.module.css`).
    expect(read('app/globals.css')).not.toMatch(/^\.wordmark\s*\{/m);
    const css = read('src/frame/Wordmark.module.css');
    for (const rule of [
      /font-size:\s*28px;/,
      /font-weight:\s*800;/,
      /letter-spacing:\s*-0\.05em;/,
      /line-height:\s*1;/,
      /padding-bottom:\s*3px;/,
      /outline:\s*2px solid var\(--sv-color-focus-ring\);/,
    ]) {
      expect(css, `the wordmark keeps ${rule}`).toMatch(rule);
    }
  });
});
