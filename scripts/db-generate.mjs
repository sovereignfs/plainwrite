// Generate the app store's migration for both dialects, with the same name, so that a reviewer reads files called 0001_<name>.sql and not
// random words.
//
//   pnpm db:generate <name>     e.g. pnpm db:generate add_project
//
// Generating is the only way a migration is made: `drizzle-kit push` is never used (DESIGN.md §18.1). CI runs this with the committed
// schemas and fails if it would write anything, so a schema change without its migration cannot be released. The sign-in's tables are
// @sovereignfs/auth's, migrated by the package.
import { spawnSync } from 'node:child_process';

const name = process.argv[2];
if (!name || !/^[a-z][a-z0-9_]*$/.test(name)) {
  console.error('usage: pnpm db:generate <name>   (lower-case letters, digits and underscores)');
  process.exit(2);
}

for (const dialect of ['sqlite', 'postgres']) {
  const result = spawnSync(
    'pnpm',
    ['exec', 'drizzle-kit', 'generate', `--config=drizzle.${dialect}.config.ts`, `--name=${name}`],
    { stdio: 'inherit' },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}
