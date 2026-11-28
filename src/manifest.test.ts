import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

const manifest = JSON.parse(read('sovereign.manifest.json')) as { prefix: string; port: number };
const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;

// DESIGN.md §5.3: the port is 3012 everywhere, and the manifest is the copy an instance reads.
describe('the port', () => {
  it('is 3012 in the manifest, under the prefix plainwrite', () => {
    expect(manifest).toMatchObject({ prefix: 'plainwrite', port: 3012 });
  });

  it('is the one `pnpm dev` and `pnpm start` listen on', () => {
    expect(scripts.dev).toContain(`--port ${manifest.port}`);
    expect(scripts.start).toContain(`PORT=\${PORT:-${manifest.port}}`);
  });

  it('is the one in the address of .env.example', () => {
    expect(read('.env.example')).toMatch(
      new RegExp(`^PLAINWRITE_URL=http://localhost:${manifest.port}$`, 'm'),
    );
  });

  it('is the one compose.yml builds with and publishes', () => {
    const compose = read('compose.yml');
    expect(compose).toContain(`PORT: '${manifest.port}'`);
    expect(compose).toContain(`'${manifest.port}:${manifest.port}'`);
  });
});
