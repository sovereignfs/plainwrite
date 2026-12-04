import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import nextConfig from './next.config';
import { config, proxy } from './proxy';

const ask = (path: string) => proxy(new NextRequest(`http://localhost:3008${path}`));
const directive = (policy: string, name: string) =>
  policy.split('; ').find((entry) => entry === name || entry.startsWith(`${name} `));

afterEach(() => vi.unstubAllEnvs());

describe('a page', () => {
  it('has a policy with a nonce of its own, and no inline or evaluated script', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const policy = ask('/sign-in').headers.get('content-security-policy') ?? '';
    const scripts = directive(policy, 'script-src') ?? '';
    expect(scripts).toMatch(/'nonce-[A-Za-z0-9+/=]{20,}' 'strict-dynamic'/);
    expect(scripts).not.toContain('unsafe-inline');
    expect(scripts).not.toContain("'unsafe-eval'");
    expect(directive(policy, 'default-src')).toBe("default-src 'self'");
    expect(directive(policy, 'connect-src')).toBe("connect-src 'self'");
    expect(directive(policy, 'frame-src')).toBe("frame-src 'none'");
    expect(directive(policy, 'img-src')).toBe("img-src 'self' blob:");
    expect(directive(policy, 'style-src-elem')).not.toContain('unsafe-inline');
  });

  it('has a new nonce each time', () => {
    expect(ask('/').headers.get('content-security-policy')).not.toBe(
      ask('/').headers.get('content-security-policy'),
    );
  });

  it('lets signing out go on to core, and nowhere else', () => {
    vi.stubEnv('PLAINWRITE_CORE_URL', 'https://sovereign.example.com');
    const policy = ask('/').headers.get('content-security-policy') ?? '';
    expect(directive(policy, 'form-action')).toBe(
      "form-action 'self' https://sovereign.example.com",
    );
  });

  it('lets an image come from core and from nowhere else, and only in suite mode', () => {
    // The person's picture core has, and the launcher's icons: the one image from beyond this app (DESIGN.md §13.2, §14), held to core's origin.
    vi.stubEnv('PLAINWRITE_CORE_URL', 'https://sovereign.example.com/base');
    const hosted = ask('/').headers.get('content-security-policy') ?? '';
    expect(directive(hosted, 'img-src')).toBe("img-src 'self' blob: https://sovereign.example.com");
    // Alone, no other site's bytes can reach a page at all.
    vi.unstubAllEnvs();
    expect(directive(ask('/').headers.get('content-security-policy') ?? '', 'img-src')).toBe(
      "img-src 'self' blob:",
    );
  });

  it('asks for https from then on, and only when the app is served over it', () => {
    expect(ask('/').headers.get('strict-transport-security')).toBeNull();
    vi.stubEnv('PLAINWRITE_URL', 'https://plainwrite.example.com');
    expect(ask('/').headers.get('strict-transport-security')).toContain('max-age=31536000');
    expect(ask('/api/health').headers.get('strict-transport-security')).toContain('max-age=');
  });
});

describe('an API answer', () => {
  it('has no page policy', () => {
    expect(ask('/api/health').headers.get('content-security-policy')).toBeNull();
  });
});

describe('every response', () => {
  it('is told not to be sniffed, framed or to leak where it came from', async () => {
    const [rule] = (await nextConfig.headers?.()) ?? [];
    expect(rule?.source).toBe('/:path*');
    expect(Object.fromEntries(rule?.headers.map((h) => [h.key, h.value]) ?? [])).toMatchObject({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
    });
  });

  it('passes through the proxy, save the built files', () => {
    const matches = new RegExp(`^${config.matcher[0]?.source}$`);
    for (const path of ['/', '/sign-in', '/api/health', '/sw.js', '/not-a-page']) {
      expect(matches.test(path), path).toBe(true);
    }
    expect(matches.test('/_next/static/chunks/app.js')).toBe(false);
  });
});
