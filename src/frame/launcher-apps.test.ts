import { describe, expect, it } from 'vitest';
import {
  appsKey,
  forgetApps,
  readApps,
  rememberApps,
  tilesOf,
  type AppTile,
} from './launcher-apps';

/** Core's own origin: the only place an app's icon may come from, as it is the one image a page shows from beyond this app (DESIGN.md §13.2). */
const CORE = 'https://core.example.org';

const app = {
  id: 'tusk',
  name: 'Tusk',
  icon: `${CORE}/api/branding/apps/tusk`,
  launchUrl: 'https://tusk.example.org',
};

/** A storage with nothing in it but what was put there, so the device's part is tested with none. */
function storageOf(start: Record<string, string> = {}) {
  const kept = new Map(Object.entries(start));
  return {
    kept,
    getItem: (name: string) => kept.get(name) ?? null,
    setItem: (name: string, value: string) => void kept.set(name, value),
    removeItem: (name: string) => void kept.delete(name),
    get length() {
      return kept.size;
    },
    key: (at: number) => [...kept.keys()][at] ?? null,
  };
}

describe('the apps a person may open, as the launcher may draw them', () => {
  it('takes what core says, and holds it to what a page may draw', () => {
    const tiles: AppTile[] = [{ ...app, launchUrl: `${app.launchUrl}/` }];
    expect(tilesOf([app], CORE)).toEqual(tiles);
  });

  it('draws an app with no icon by nothing at all, which the design system says by its first letter', () => {
    expect(tilesOf([{ ...app, icon: null }], CORE)[0]?.icon).toBeNull();
    // An icon of somebody else's site is no icon: the policy would refuse it anyway.
    expect(
      tilesOf([{ ...app, icon: 'https://elsewhere.example/tusk.png' }], CORE)[0]?.icon,
    ).toBeNull();
  });

  it('leaves out anything that is not an app with a name and an address to open', () => {
    const junk = [
      null,
      'tusk',
      7,
      {},
      { id: 'no-name', launchUrl: 'https://a.example' },
      { name: 'No id', launchUrl: 'https://a.example' },
      { id: 'no-address', name: 'No address' },
      { ...app, name: '   ' },
      // One real app among them, to show the rest are left out and it is not.
      app,
    ];
    expect(tilesOf(junk, CORE)).toEqual([{ ...app, launchUrl: `${app.launchUrl}/` }]);
  });

  it('never puts an address in a page that a person could be sent to by its own bytes', () => {
    for (const launchUrl of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      '//tusk.example.org',
      'tusk.example.org',
      '/local/path',
      'https://core.example.org:pw@tusk.example.org',
      'x'.repeat(4000),
    ]) {
      expect(tilesOf([{ ...app, launchUrl }], CORE), launchUrl).toEqual([]);
    }
  });

  it('leaves out the app the launcher is drawn in, and an id said twice', () => {
    const twice = [
      app,
      { ...app, id: 'ledger', name: 'Ledger', launchUrl: 'https://ledger.example.org' },
      { ...app, name: 'Tusk again', launchUrl: 'https://other.example.org' },
    ];
    expect(tilesOf(twice, CORE, 'ledger').map((tile) => tile.id)).toEqual(['tusk']);
    // Without being told which app this is, nothing is left out for being itself.
    expect(tilesOf(twice, CORE).map((tile) => tile.id)).toEqual(['tusk', 'ledger']);
  });

  it('draws at most forty, in the order core gave them', () => {
    const many = Array.from({ length: 60 }, (_, at) => ({
      ...app,
      id: `app-${at}`,
      name: `App ${at}`,
      launchUrl: `https://app${at}.example.org`,
    }));
    const tiles = tilesOf(many, CORE);
    expect(tiles).toHaveLength(40);
    expect(tiles[0]?.id).toBe('app-0');
    expect(tiles[39]?.id).toBe('app-39');
  });

  it('cuts a name that is longer than a line rather than trusting it', () => {
    expect(tilesOf([{ ...app, name: 'x'.repeat(200) }], CORE)).toEqual([]);
    expect(tilesOf([{ ...app, name: 'x'.repeat(80) }], CORE)).toHaveLength(1);
  });

  it('is nothing at all when core said nothing, or said it wrong', () => {
    expect(tilesOf(undefined, CORE)).toEqual([]);
    expect(tilesOf({ apps: [] }, CORE)).toEqual([]);
    expect(tilesOf('tusk', CORE)).toEqual([]);
  });
});

describe("what this device kept of an account's apps", () => {
  it('is kept under the account alone, and read back as it was written', () => {
    const storage = storageOf();
    const tiles = tilesOf([app], CORE);
    rememberApps(storage, 'person-1', tiles);
    expect(storage.kept.has(appsKey('person-1'))).toBe(true);
    expect(readApps(storage, 'person-1', CORE)).toEqual(tiles);
    // Another account on the same device is not shown this one's apps.
    expect(readApps(storage, 'person-2', CORE)).toBeUndefined();
  });

  it('is held to the same rules coming back as going in, since the device is not ours either', () => {
    const storage = storageOf({
      [appsKey('person-1')]: JSON.stringify([
        { ...app, launchUrl: 'javascript:alert(1)' },
        { id: 'ledger', name: 'Ledger', launchUrl: 'https://ledger.example.org', icon: null },
      ]),
    });
    expect(readApps(storage, 'person-1', CORE)?.map((tile) => tile.id)).toEqual(['ledger']);
  });

  it('is nothing where nothing was kept, where what was kept is not what was written, or where there is no storage', () => {
    expect(readApps(storageOf(), 'person-1', CORE)).toBeUndefined();
    expect(
      readApps(storageOf({ [appsKey('person-1')]: 'not json' }), 'person-1', CORE),
    ).toBeUndefined();
    expect(readApps(undefined, 'person-1', CORE)).toBeUndefined();
    expect(() => rememberApps(undefined, 'person-1', [])).not.toThrow();
  });

  it('is forgotten when the person signs out, every account of this device at once, and nothing else is touched', () => {
    const storage = storageOf({
      [appsKey('person-1')]: '[]',
      [appsKey('person-2')]: '[]',
      'plainwrite:draft:entry-9': 'kept text',
      other: 'value',
    });
    forgetApps(storage);
    expect(storage.kept.has(appsKey('person-1'))).toBe(false);
    expect(storage.kept.has(appsKey('person-2'))).toBe(false);
    // What the drafts keep has a prefix of its own and stays: `forgetKept` is its own, and signing out clears it there.
    expect(storage.kept.has('plainwrite:draft:entry-9')).toBe(true);
    expect(storage.kept.has('other')).toBe(true);
    expect(() => forgetApps(undefined)).not.toThrow();
  });
});
