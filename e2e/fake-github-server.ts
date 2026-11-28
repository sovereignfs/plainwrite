// The fake GitHub (src/testing/github), started beside the app for the browser tests: `node e2e/fake-github-server.ts`.
import { SAMPLE_SITE } from '../src/testing/github/sample-site.ts';
import { FakeGitHub } from '../src/testing/github/server.ts';
import { PORTS } from './ports.ts';

const github = await new FakeGitHub().start(PORTS.github);
github.addToken('ghp_e2e_owner_token', {
  user: { login: 'asha', id: 101, name: 'Asha' },
  kind: 'classic',
  scopes: ['repo'],
});
github.createRepository({ owner: 'asha', name: 'field-notes', files: SAMPLE_SITE });
console.log(`fake GitHub on ${github.url}`);
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => void github.close().then(() => process.exit(0)));
}
