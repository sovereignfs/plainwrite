import { defineConfig } from 'drizzle-kit';

// See drizzle.sqlite.config.ts.
export default defineConfig({
  schema: ['./src/db/schema/postgres/app.ts'],
  out: './migrations/postgres',
  dialect: 'postgresql',
});
