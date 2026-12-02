import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Autosave,
  type Content,
  forgetKept,
  type Keeping,
  type SaveAnswer,
  type State,
} from './autosave';

const DRAFT = { id: 'd1', version: 1, fields: { title: 'Hello' }, body: 'Text\n' };
const SAVED: Content = { fields: DRAFT.fields, body: DRAFT.body };
const typed = (body: string): Content => ({ fields: { title: 'Hello' }, body });

function memory(): Keeping & { held: Map<string, string> } {
  const held = new Map<string, string>();
  return {
    held,
    getItem: (key) => held.get(key) ?? null,
    setItem: (key, value) => void held.set(key, value),
    removeItem: (key) => void held.delete(key),
  };
}

function setup(
  answer: (version: number, content: Content) => SaveAnswer | Promise<SaveAnswer>,
  storage: Keeping | undefined = memory(),
  keptBy: string | undefined = undefined,
) {
  const states: State[] = [];
  const save = vi.fn((version: number, content: Content) =>
    Promise.resolve(answer(version, content)),
  );
  const auto = new Autosave({
    draft: DRAFT,
    save,
    storage,
    ...(keptBy === undefined ? {} : { keptBy }),
    onChange: (s) => states.push(s),
    delayMs: 3000,
  });
  return { auto, save, states, last: () => states.at(-1) as State };
}
const ok = (version: number, content: Content): SaveAnswer => ({
  ok: true,
  draft: { version, ...content },
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('saving as a person types', () => {
  it('saves a few seconds after typing stops, once, on the version it began from', async () => {
    const { auto, save, last } = setup((v, c) => ok(v + 1, c));
    auto.edit(typed('T'));
    auto.edit(typed('Te'));
    auto.edit(typed('Tex'));
    expect(last().status).toBe('dirty');
    await vi.advanceTimersByTimeAsync(2999);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(1, typed('Tex'));
    expect(last()).toMatchObject({ status: 'saved', version: 2 });
  });

  it('saves at once when asked, as on leaving the page, and not when there is nothing to save', async () => {
    const { auto, save } = setup((v, c) => ok(v + 1, c));
    await auto.flush();
    expect(save).not.toHaveBeenCalled();
    auto.edit(typed('Changed'));
    await auto.flush();
    expect(save).toHaveBeenCalledTimes(1);
    await auto.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('is not saved at all when the text is typed and then put back as it was', async () => {
    const { auto, save, last } = setup((v, c) => ok(v + 1, c));
    auto.edit(typed('Changed'));
    auto.edit(SAVED);
    expect(last().status).toBe('saved');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).not.toHaveBeenCalled();
  });

  it('follows with another save for what was typed while one was on its way', async () => {
    let release: (answer: SaveAnswer) => void = () => undefined;
    const slow = new Promise<SaveAnswer>((resolve) => (release = resolve));
    const { auto, save, last } = setup((v, c) => (v === 1 ? slow : ok(v + 1, c)));
    auto.edit(typed('One'));
    const first = auto.flush();
    auto.edit(typed('One more'));
    release(ok(2, typed('One')));
    await first;
    expect(last().status).toBe('dirty');
    await vi.advanceTimersByTimeAsync(3000);
    expect(save).toHaveBeenLastCalledWith(2, typed('One more'));
    expect(last()).toMatchObject({ status: 'saved', version: 3 });
  });
});

describe('what is kept in the browser', () => {
  it('holds unsaved text until a save succeeds, and then none', async () => {
    const storage = memory();
    const { auto } = setup((v, c) => ok(v + 1, c), storage);
    auto.edit(typed('Unsaved'));
    expect(storage.held.get('plainwrite:draft:d1')).toContain('Unsaved');
    await auto.flush();
    expect(storage.held.size).toBe(0);
  });

  it('offers text kept from before, if it was typed on the version that was loaded and differs from it', () => {
    const storage = memory();
    storage.setItem('plainwrite:draft:d1', JSON.stringify({ version: 1, content: typed('Lost') }));
    expect(setup((v, c) => ok(v + 1, c), storage).auto.recovered).toEqual(typed('Lost'));
  });

  it('does not offer text typed on another version, or the same text, or something that is not text', () => {
    for (const kept of [
      JSON.stringify({ version: 0, content: typed('Old') }),
      JSON.stringify({ version: 1, content: SAVED }),
      '{not json',
      JSON.stringify({ version: 1 }),
    ]) {
      const storage = memory();
      storage.setItem('plainwrite:draft:d1', kept);
      expect(setup((v, c) => ok(v + 1, c), storage).auto.recovered).toBeUndefined();
    }
  });

  it('works with no storage, and with one that throws', async () => {
    const throwing: Keeping = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    for (const storage of [undefined, throwing]) {
      const { auto, last } = setup((v, c) => ok(v + 1, c), storage);
      auto.edit(typed('Typed'));
      await auto.flush();
      expect(last().status).toBe('saved');
    }
  });
});

describe('when someone else saved first', () => {
  const newer = { version: 2, fields: { title: 'Theirs' }, body: 'Their text\n' };
  const stale = (): SaveAnswer => ({
    ok: false,
    error: 'Someone else saved this draft meanwhile.',
    newer,
  });

  it('shows their version and keeps the person’s own text, and saves nothing more until they choose', async () => {
    const { auto, save, last } = setup(stale);
    auto.edit(typed('Mine'));
    await auto.flush();
    expect(last()).toMatchObject({ status: 'stale', newer, current: typed('Mine') });
    auto.edit(typed('Mine, more'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(last().current).toEqual(typed('Mine, more'));
  });

  it('takes their version when the person chooses it, dropping their own text by that choice', async () => {
    const { auto, last } = setup(stale);
    auto.edit(typed('Mine'));
    await auto.flush();
    auto.useTheirs();
    expect(last()).toMatchObject({
      status: 'saved',
      version: 2,
      current: { fields: { title: 'Theirs' }, body: 'Their text\n' },
    });
  });

  it('keeps the person’s text over theirs when they choose, saving it on the newer version', async () => {
    let calls = 0;
    const { auto, save, last } = setup((v, c) => (++calls === 1 ? stale() : ok(v + 1, c)));
    auto.edit(typed('Mine'));
    await auto.flush();
    await auto.keepMine();
    expect(save).toHaveBeenLastCalledWith(2, typed('Mine'));
    expect(last()).toMatchObject({ status: 'saved', version: 3, current: typed('Mine') });
  });
});

describe('when the save does not happen', () => {
  it('keeps the text, says so, and tries again', async () => {
    let calls = 0;
    const { auto, last } = setup((v, c) => {
      if (++calls === 1) throw new Error('offline');
      return ok(v + 1, c);
    });
    auto.edit(typed('Offline'));
    await auto.flush();
    expect(last()).toMatchObject({ status: 'error', current: typed('Offline') });
    await vi.advanceTimersByTimeAsync(3000);
    expect(last()).toMatchObject({ status: 'saved', version: 2 });
  });
});

describe('whose kept text it is', () => {
  it('records who the text was kept for, and offers it back to them alone', () => {
    const storage = memory();
    const { auto } = setup((v, c) => ok(v + 1, c), storage, 'person-a');
    auto.edit(typed('Mine'));
    expect(storage.held.get('plainwrite:draft:d1')).toContain('person-a');
    // The same browser, now signed in as someone else: the text is not offered, though it stays on disk until it is written over.
    const other = setup((v, c) => ok(v + 1, c), storage, 'person-b').auto;
    expect(other.recovered).toBeUndefined();
    // And it is offered back to the one it was kept for.
    expect(setup((v, c) => ok(v + 1, c), storage, 'person-a').auto.recovered).toEqual(
      typed('Mine'),
    );
  });

  it('offers back nothing kept before a person was named', () => {
    const storage = memory();
    storage.setItem('plainwrite:draft:d1', JSON.stringify({ version: 1, content: typed('Old') }));
    const { auto } = setup((v, c) => ok(v + 1, c), storage, 'person-a');
    expect(auto.recovered).toBeUndefined();
  });
});

describe('signing out', () => {
  it('forgets every text kept for a draft, and nothing else of the browser’s', () => {
    const held = new Map([
      ['plainwrite:draft:a', '{}'],
      ['plainwrite:draft:b', '{}'],
      ['something-else', 'kept'],
    ]);
    const storage = {
      get length() {
        return held.size;
      },
      key: (at: number) => [...held.keys()][at] ?? null,
      getItem: (name: string) => held.get(name) ?? null,
      setItem: (name: string, value: string) => void held.set(name, value),
      removeItem: (name: string) => void held.delete(name),
    };
    forgetKept(storage);
    expect([...held.keys()]).toEqual(['something-else']);
  });

  it('does not throw where storage is missing or blocked', () => {
    forgetKept(undefined);
    expect(() =>
      forgetKept({
        get length(): number {
          throw new Error('blocked');
        },
        key: () => null,
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => undefined,
      }),
    ).not.toThrow();
  });
});
