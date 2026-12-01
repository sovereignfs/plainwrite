import { describe, expect, it } from 'vitest';
import type { NoticeKind } from './raise';
import { wordsFor } from './words';

const KINDS: readonly NoticeKind[] = [
  'token-expires-week',
  'token-expires-day',
  'token-refused',
  'sharing-off',
  'owner-now',
  'owner-token-needed',
  'draft-ready',
  'build-failed',
];
const PROJECT = { id: 'p 1', name: 'Field notes' };

describe('what a notice says', () => {
  it('has words, a place to go and a reason to be mailed or not, for every kind', () => {
    for (const kind of KINDS) {
      const words = wordsFor({ kind, project: PROJECT });
      expect(words.title.length, kind).toBeGreaterThan(10);
      expect(words.body.length, kind).toBeGreaterThan(20);
      expect(words.path.startsWith('/'), kind).toBe(true);
      expect(typeof words.mail, kind).toBe('boolean');
    }
  });

  it('names the project in the body and goes to its page, with the id made safe', () => {
    const words = wordsFor({ kind: 'token-expires-week', project: PROJECT });
    expect(words.body).toContain('Field notes');
    expect(words.path).toBe('/projects/p%201/token');
    expect(wordsFor({ kind: 'sharing-off', project: PROJECT }).path).toBe('/projects/p%201/token');
    expect(wordsFor({ kind: 'owner-now', project: PROJECT }).path).toBe('/projects/p%201/settings');
    expect(wordsFor({ kind: 'draft-ready', project: PROJECT }).path).toBe('/projects/p%201/drafts');
    expect(wordsFor({ kind: 'build-failed', project: PROJECT }).path).toBe(
      '/projects/p%201/history',
    );
  });

  it('goes home, and says “a project”, where the project is not there any more', () => {
    for (const kind of KINDS) {
      const words = wordsFor({ kind, project: undefined });
      expect(words.path, kind).toBe('/');
      expect(words.title + words.body, kind).not.toContain('undefined');
    }
    expect(wordsFor({ kind: 'sharing-off', project: undefined }).body).toContain('a project');
  });

  it('keeps the bell’s own, a draft marked ready, out of the inbox, and mails the rest', () => {
    expect(wordsFor({ kind: 'draft-ready', project: PROJECT }).mail).toBe(false);
    for (const kind of KINDS.filter((each) => each !== 'draft-ready')) {
      expect(wordsFor({ kind, project: PROJECT }).mail, kind).toBe(true);
    }
  });
});
