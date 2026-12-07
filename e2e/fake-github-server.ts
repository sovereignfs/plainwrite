// The fake GitHub (src/testing/github), started beside the app for the browser tests: `node e2e/fake-github-server.ts`.
import { DEMO_SITE } from '../src/testing/github/demo-site.ts';
import { SAMPLE_SITE } from '../src/testing/github/sample-site.ts';
import { FakeGitHub } from '../src/testing/github/server.ts';
import { GITHUB_TOKENS } from './github-tokens.ts';
import { PORTS } from './ports.ts';

const github = await new FakeGitHub().start(PORTS.github);
github.addToken(GITHUB_TOKENS.owner, {
  user: { login: 'asha', id: 101, name: 'Asha' },
  kind: 'classic',
  scopes: ['repo'],
});
github.addToken(GITHUB_TOKENS.ownerRenewed, {
  user: { login: 'asha', id: 101, name: 'Asha' },
  kind: 'fine_grained',
  permissions: { contents: 'write', statuses: 'read', deployments: 'read' },
});
github.addToken(GITHUB_TOKENS.editor, {
  user: { login: 'ben', id: 102, name: 'Ben' },
  kind: 'fine_grained',
  permissions: { contents: 'write', statuses: 'read', deployments: 'read' },
});
github.createRepository({
  owner: 'asha',
  name: 'field-notes',
  collaborators: ['ben'],
  files: SAMPLE_SITE,
});
// Sites a test asks for one of its own, since setting a site up changes it (e2e/site.spec.ts): one with no model, and one whose model
// leaves out a field its content config requires, which the owner is warned of and mends.
const DRIFTED = JSON.stringify(
  {
    version: 1,
    engine: 'astro',
    collections: [
      {
        name: 'posts',
        folder: 'content/posts',
        fields: [{ name: 'title', type: 'text', required: true }],
      },
    ],
  },
  null,
  2,
);
// A site a person writes in: its model is committed, so that its collection can be opened and edited (e2e/journeys.spec.ts).
github.templates.set('writer', { owner: 'asha', collaborators: ['ben'], files: DEMO_SITE });
github.templates.set('site', { owner: 'asha', files: SAMPLE_SITE });
github.templates.set('drifted', {
  owner: 'asha',
  files: { ...SAMPLE_SITE, 'plainwrite.json': `${DRIFTED}\n` },
});
console.log(`fake GitHub on ${github.url}`);
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => void github.close().then(() => process.exit(0)));
}
