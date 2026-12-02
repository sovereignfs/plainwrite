'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Autosave, type Content, type Keeping, type SaveAnswer, type State } from './autosave';

/** The browser's storage, or nothing where it is blocked: some browsers throw on the first touch of it. */
function browserStorage(): Keeping | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * A draft that saves itself as the person edits it (`autosave.ts`): the page gives the draft as it was loaded and the action that saves
 * it, and has back the state to show (saved, saving, someone else's newer version, an error) and the ways to change it. A save is made
 * when the page is hidden or left, so that nothing typed is lost to closing a tab.
 */
export function useAutosave(
  draft: { readonly id: string; readonly version: number } & Content,
  save: (version: number, content: Content) => Promise<SaveAnswer>,
  /** The acting person's id, so that kept text is only offered back to them (`autosave.ts`). */
  keptBy: string,
) {
  const [state, setState] = useState<State>({
    status: 'saved',
    version: draft.version,
    current: { fields: draft.fields, body: draft.body },
  });
  const auto = useRef<Autosave | undefined>(undefined);
  const saver = useRef(save);
  saver.current = save;
  // Only the draft's identity starts a new controller: the page re-renders with newer copies of the draft as each save is made.
  const first = useRef(draft);
  // Whose text this is does not change while the page is open, so it is held as the draft is.
  const kept = useRef(keptBy);
  const [recovered, setRecovered] = useState<Content | undefined>();

  useEffect(() => {
    const controller = new Autosave({
      draft: first.current,
      save: (version, content) => saver.current(version, content),
      storage: browserStorage(),
      keptBy: kept.current,
      onChange: setState,
    });
    auto.current = controller;
    setRecovered(controller.recovered);
    const leave = () => void controller.flush();
    const hidden = () => {
      if (document.visibilityState === 'hidden') leave();
    };
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', hidden);
      leave();
      controller.dispose();
      auto.current = undefined;
    };
  }, []);

  return {
    state,
    /** Text kept in this browser from before, which the person may take back. */
    recovered,
    edit: useCallback((content: Content) => auto.current?.edit(content), []),
    saveNow: useCallback(() => auto.current?.flush() ?? Promise.resolve(), []),
    useTheirs: useCallback(() => auto.current?.useTheirs(), []),
    keepMine: useCallback(() => auto.current?.keepMine() ?? Promise.resolve(), []),
    takeRecovered: useCallback(() => {
      auto.current?.takeRecovered();
      setRecovered(undefined);
    }, []),
  };
}
