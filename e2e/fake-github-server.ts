// The fake GitHub (src/testing/github), started beside the app for the browser tests: `node e2e/fake-github-server.ts`.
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
const WRITER_MODEL = JSON.stringify(
  {
    version: 1,
    engine: 'astro',
    media: { folder: 'src/assets', reference: 'relative' },
    collections: [
      {
        name: 'posts',
        label: 'Posts',
        folder: 'content/posts',
        create: { format: 'md', filename: '{slug}' },
        fields: [
          { name: 'title', type: 'text', required: true },
          { name: 'date', type: 'date' },
          { name: 'tags', type: 'list', of: 'text' },
          { name: 'cover', type: 'image' },
        ],
        summary: ['title', 'date'],
        sort: { field: 'date', order: 'desc' },
      },
    ],
  },
  null,
  2,
);
github.templates.set('writer', {
  owner: 'asha',
  collaborators: ['ben'],
  files: { ...SAMPLE_SITE, 'plainwrite.json': `${WRITER_MODEL}\n` },
});
github.templates.set('site', { owner: 'asha', files: SAMPLE_SITE });
github.templates.set('drifted', {
  owner: 'asha',
  files: { ...SAMPLE_SITE, 'plainwrite.json': `${DRIFTED}\n` },
});
console.log(`fake GitHub on ${github.url}`);
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => void github.close().then(() => process.exit(0)));
}
