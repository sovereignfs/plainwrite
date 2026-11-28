import type { NextConfig } from 'next';
import { SECURITY_HEADERS } from './src/security/csp';

const config: NextConfig = {
  // One self-contained server in .next/standalone: what the image runs (see the Dockerfile).
  output: 'standalone',
  poweredByHeader: false,
  // `next dev` would otherwise add a block to AGENTS.md, which `npm create @sovereignfs app sync` writes in part and whose rules already
  // send an agent to the guide in node_modules/next/dist/docs/.
  agentRules: false,
  // Loaded by Node at run time, not bundled: pg for PostgreSQL, and libsql, whose native addon only the `file:` database loads.
  serverExternalPackages: ['pg', '@libsql/client', 'libsql'],
  // The headers every response has, pages and APIs alike (DESIGN.md §5.3). A page's own policy, which has a nonce, is the proxy's.
  async headers() {
    return [{ source: '/:path*', headers: [...SECURITY_HEADERS] }];
  },
};

export default config;
