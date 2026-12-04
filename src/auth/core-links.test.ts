import { describe, expect, it } from 'vitest';
import { pictureOf } from './core-links';

/** The person's picture, which comes from core and is the one image a page shows from beyond this app (DESIGN.md §13.2, §14). */
const CORE = 'https://core.example.org';

describe("a person's picture as core names it", () => {
  it('is taken when it is an address on core, and is kept as core wrote it', () => {
    expect(pictureOf(`${CORE}/avatars/asha.png`, CORE)).toBe(`${CORE}/avatars/asha.png`);
    // A path, a query: an address on core is an address on core.
    expect(pictureOf(`${CORE}/avatars/asha.png?size=64`, CORE)).toBe(
      `${CORE}/avatars/asha.png?size=64`,
    );
  });

  it('is never an address of another site, however like core it looks', () => {
    expect(pictureOf('https://elsewhere.example/asha.png', CORE)).toBeUndefined();
    expect(pictureOf('https://core.example.org.evil/asha.png', CORE)).toBeUndefined();
    expect(pictureOf('https://core.example.org:8443/asha.png', CORE)).toBeUndefined();
    // A protocol-relative address is another site's too.
    expect(pictureOf('//core.example.org/asha.png', CORE)).toBeUndefined();
  });

  it('is never a scheme that puts bytes or a script in the page', () => {
    expect(pictureOf('data:image/png;base64,AAAA', CORE)).toBeUndefined();
    expect(pictureOf('javascript:alert(1)', CORE)).toBeUndefined();
    expect(pictureOf('file:///etc/passwd', CORE)).toBeUndefined();
    expect(
      pictureOf('blob:https://core.example.org/00000000-0000-4000-8000-000000000000', CORE),
    ).toBeUndefined();
  });

  it('is never an address carrying a person and a password for the request', () => {
    expect(
      pictureOf('https://core.example.org:password@core.example.org/a.png', CORE),
    ).toBeUndefined();
  });

  it('is nothing when there is no picture, no core, or neither is an address', () => {
    expect(pictureOf(null, CORE)).toBeUndefined();
    expect(pictureOf(undefined, CORE)).toBeUndefined();
    expect(pictureOf('', CORE)).toBeUndefined();
    expect(pictureOf('not an address', CORE)).toBeUndefined();
    expect(pictureOf(`${CORE}/a.png`, '')).toBeUndefined();
    expect(pictureOf(`${CORE}/a.png`, 'not an address')).toBeUndefined();
    // Standalone, where there is no core: the initials, always.
    expect(pictureOf('https://elsewhere.example/asha.png', '')).toBeUndefined();
  });

  it('is judged by the origin, so a different port or a different scheme is not core', () => {
    // Core is https here, so its http address on the same host is not the same origin.
    expect(pictureOf('http://core.example.org/asha.png', CORE)).toBeUndefined();
  });

  it('agrees with core over https and http alike when the origins match', () => {
    const local = 'http://127.0.0.1:3000';
    expect(pictureOf(`${local}/avatars/asha.png`, local)).toBe(`${local}/avatars/asha.png`);
  });
});
