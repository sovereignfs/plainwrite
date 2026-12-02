import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The sign-in page in suite mode (DESIGN.md §13.1): straight to core, keeping where the person was going, and a problem shown, not looped. */
const ways = vi.hoisted(() => ({
  value: { core: { issuer: 'https://core.example' }, local: false } as unknown,
}));
vi.mock('@/src/auth/server', () => ({
  waysIn: () => ways.value,
  mailAvailable: () => false,
  signUpOffered: () => Promise.resolve(false),
}));
vi.mock('@/src/auth/session', () => ({ sendOnIfSignedIn: () => Promise.resolve() }));
vi.mock('../ui', () => ({
  AuthCard: ({ children }: { children: unknown }) => <section>{children as never}</section>,
  BrandBadge: () => null,
}));
vi.mock('@/app/sign-in/panel', () => ({
  SignInPanel: ({ problem, core }: { problem?: string; core: boolean }) => (
    <p data-core={String(core)}>{problem}</p>
  ),
}));

import SignInPage from '@/app/sign-in/page';

async function visit(query: Record<string, string>) {
  try {
    return {
      html: renderToStaticMarkup(await SignInPage({ searchParams: Promise.resolve(query) })),
    };
  } catch (error) {
    const { digest } = error as { digest?: string };
    if (!digest?.startsWith('NEXT_REDIRECT')) throw error;
    return { redirect: digest.split(';')[2] };
  }
}

beforeEach(() => {
  ways.value = { core: { issuer: 'https://core.example' }, local: false };
});

describe('the sign-in page with core the only way in', () => {
  it('sends the person straight to core, keeping where they were going', async () => {
    expect(await visit({ returnTo: '/projects/abc/drafts' })).toEqual({
      redirect: '/api/auth/sign-in/sovereign?returnTo=%2Fprojects%2Fabc%2Fdrafts',
    });
  });

  it('keeps the invitation’s address through the round trip', async () => {
    expect(await visit({ returnTo: '/invite/abc123' })).toEqual({
      redirect: '/api/auth/sign-in/sovereign?returnTo=%2Finvite%2Fabc123',
    });
  });

  it('never sends one to an address of another site', async () => {
    const answer = await visit({ returnTo: 'https://evil.example/steal' });
    expect(answer.redirect).toBe('/api/auth/sign-in/sovereign?returnTo=%2F');
  });

  it('shows what went wrong, in words, and does not send the person to core again', async () => {
    for (const [code, words] of [
      ['sovereign', 'Signing in through Sovereign did not work. Try again.'],
      ['sovereign_email', 'Sovereign did not share your email address, which this app needs.'],
      ['sovereign_refused', 'This account cannot sign in here.'],
    ] as const) {
      const answer = await visit({ error: code });
      expect(answer.redirect, code).toBeUndefined();
      expect(answer.html, code).toContain(words);
    }
  });

  it('shows the page, and not a loop, for a reason it does not know either', async () => {
    const answer = await visit({ error: 'something-new' });
    expect(answer.redirect).toBeUndefined();
    expect(answer.html).toContain('data-core="true"');
  });
});
