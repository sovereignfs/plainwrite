// A realistic Plainwrite to develop against: `pnpm seed`, or `pnpm seed -- --remove` to take it away. The work is in `scripts/seed.ts` and
// `src/seed/seed.ts`; this only runs it, through `jiti`, which reads TypeScript, so that it uses the app's own code and not a copy of it.
import { fileURLToPath } from 'node:url';
import { createJiti } from 'jiti';

// `@/` is the app's root, as in tsconfig.json: a few modules of `src/` name it.
const jiti = createJiti(import.meta.url, {
  alias: { '@': fileURLToPath(new URL('..', import.meta.url)) },
});
const { main } = await jiti.import('./seed.ts');
process.exit(await main(process.argv.slice(2)));
