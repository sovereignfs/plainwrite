// The JSON Schema of plainwrite.json, version 1 (DESIGN.md §6.1), for an editor that checks the file. The same for everyone.
import { getConfig } from '@/src/config/current';
import { jsonSchema } from '@/src/site/schema';

export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json(jsonSchema(`${getConfig().url}/schema/v1.json`), {
    headers: { 'content-type': 'application/schema+json', 'cache-control': 'public, max-age=3600' },
  });
}
