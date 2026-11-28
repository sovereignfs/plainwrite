import { describe, expect, it } from 'vitest';
import { GITHUB_API, resolveGitHub } from './config';

const resolve = (value: string | undefined) => {
  const problems: string[] = [];
  const settings = resolveGitHub(() => value, problems);
  return { ...settings, problems };
};

describe('PLAINWRITE_GITHUB_API_URL', () => {
  it('is GitHub’s own unless set', () => {
    expect(resolve(undefined)).toEqual({ apiUrl: GITHUB_API, problems: [] });
  });

  it('takes another https address with its path, and http on this machine, without a closing slash', () => {
    expect(resolve('https://github.example.com/api/v3/')).toEqual({
      apiUrl: 'https://github.example.com/api/v3',
      problems: [],
    });
    expect(resolve('http://127.0.0.1:3613')).toEqual({
      apiUrl: 'http://127.0.0.1:3613',
      problems: [],
    });
  });

  it.each([
    'http://github.example.com',
    'https://user:secret@github.example.com',
    'https://github.example.com?token=secret',
    'https://github.example.com/#secret',
    'secret',
  ])('refuses %s, naming the setting and not the value', (value) => {
    const { problems } = resolve(value);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('PLAINWRITE_GITHUB_API_URL');
    expect(problems[0]).not.toContain('secret');
  });
});
