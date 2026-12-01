import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** Documents (task 10.2): every setting `.env.example` names is in the README, and the guide's links go to files that are there. */
const root = (name: string) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const read = (name: string) => readFileSync(root(name), 'utf8');

describe('the README', () => {
  it('says every setting `.env.example` has, so that an operator never needs a source file to learn one', () => {
    const example = read('.env.example');
    const settings = new Set(
      [...example.matchAll(/^#?\s*(PLAINWRITE_[A-Z0-9_]+)=/gm)].map((match) => match[1] as string),
    );
    expect(settings.size).toBeGreaterThan(25);
    const readme = read('README.md');
    const missing = [...settings].filter((name) => !readme.includes(name));
    expect(missing).toEqual([]);
  });

  it('names no setting that `.env.example` does not have', () => {
    const example = read('.env.example');
    const mentioned = new Set(
      [...read('README.md').matchAll(/`(PLAINWRITE_[A-Z0-9_]+)`/g)].map(
        (match) => match[1] as string,
      ),
    );
    for (const name of mentioned) {
      // Settings of the tests and of the seed, which no server reads.
      if (name.startsWith('PLAINWRITE_TEST_') || name === 'PLAINWRITE_DEV_GITHUB_PORT') continue;
      expect(example, name).toContain(name);
    }
  });
});

describe('the guide', () => {
  it('is linked from the README, and covers the journeys’ steps in order', () => {
    expect(read('README.md')).toContain('docs/guide.md');
    const guide = read('docs/guide.md');
    const order = [
      '## 1. Make a token',
      '## 2. Connect the repository',
      '## 3. Set the site up',
      '## 4. Write',
      '## 5. Publish',
      '## 6. Bring others',
    ];
    const at = order.map((heading) => guide.indexOf(heading));
    expect(at.every((index) => index >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('tells each thing the design promises a site owner: the token’s permissions, what sharing means, the file by field, branch protection', () => {
    // As a person reads it: its line breaks and its bold are layout.
    const guide = read('docs/guide.md').replace(/\*\*/g, '').replace(/\s+/g, ' ');
    for (const phrase of [
      'Contents: read and write',
      'Commit statuses: read',
      'Sharing lends GitHub access, never a role',
      'plainwrite/media',
      'Branch protection',
      'byte for byte',
      'media',
      'reference',
    ]) {
      expect(guide, phrase).toContain(phrase);
    }
    // Every field type of the design is named.
    for (const type of [
      'text',
      'number',
      'boolean',
      'date',
      'select',
      'list',
      'image',
      'reference',
      'object',
    ]) {
      expect(guide, type).toContain(`\`${type}\``);
    }
  });
});
