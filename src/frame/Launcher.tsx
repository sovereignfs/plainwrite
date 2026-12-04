'use client';

import { useEffect, useMemo, useState } from 'react';
import { AppsLauncher, appsLauncherItems } from '@sovereignfs/ui';
import { type AppTile, readApps, rememberApps, tilesOf } from './launcher-apps';

/**
 * **The launcher** (DESIGN.md §13.2, §14), in the header and **in suite mode only**: the apps this person may open on the instance, as the design
 * system's `AppsLauncher` draws them. It opens at once from what this device kept of them (`launcher-apps.ts`, per account, so it opens with no
 * network), asks for the list again each time a page opens (`GET /api/account/apps`, which asks core as the person) and keeps the answer. **A call
 * that fails changes nothing but that call**: core out of reach, a core that lists no apps, or a person with no token for it yet (they signed in
 * before this existed) leaves what the device had, and with nothing to draw, nothing is drawn. The frame draws no launcher on a phone, so on one
 * this asks for nothing. The icons are core's own addresses: the one image, with the person's picture, that comes from beyond this app.
 */
export function Launcher({ accountId, core }: { accountId: string; core: string }) {
  // Not known until the page is in the browser: what this device kept is nothing the server can render.
  const [tiles, setTiles] = useState<AppTile[] | undefined>(undefined);
  useEffect(() => {
    setTiles(readApps(window.localStorage, accountId, core));
    const controller = new AbortController();
    void fetch('/api/account/apps', { cache: 'no-store', signal: controller.signal })
      .then(async (reply) => (reply.ok ? ((await reply.json()) as { apps?: unknown }) : null))
      .then((body) => {
        if (!body || !Array.isArray(body.apps)) return;
        const fresh = tilesOf(body.apps, core);
        rememberApps(window.localStorage, accountId, fresh);
        setTiles(fresh);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [accountId, core]);
  const items = useMemo(() => appsLauncherItems(tiles ?? []), [tiles]);
  if (items.length === 0) return null;
  return <AppsLauncher items={items} aria-label="Apps" align="right" />;
}
