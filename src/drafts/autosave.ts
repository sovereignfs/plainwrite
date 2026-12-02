/**
 * **Saving a draft as the person types** (DESIGN.md §8): a few seconds after typing stops, and on leaving. Each save carries the version it
 * was made on, so a save beside a newer one (two members typing at once) is refused and the editor shows the newer draft beside the
 * person's own text, which is **kept**: nothing a person typed is dropped for another's. Text not yet saved is also kept in the browser,
 * where it can be had back after the page was closed or the connection lost, until a save succeeds; the browser's storage may be missing
 * or full, so every use of it is in a `try` and nothing relies on it. Framework-free, so a test drives it with a clock and a fake storage.
 */
export interface Content {
  readonly fields: Readonly<Record<string, unknown>>;
  readonly body: string | null;
}

/** What a save answers, as `saveDraftAction` does. */
export type SaveAnswer =
  | { readonly ok: true; readonly draft: { readonly version: number } & Content }
  | {
      readonly ok: false;
      readonly error: string;
      readonly newer?: { readonly version: number } & Content;
    };

export type Status =
  /** Nothing typed that is not saved. */
  | 'saved'
  /** Typed, and a save is waiting for the typing to stop. */
  | 'dirty'
  | 'saving'
  /** Someone saved a newer version: theirs is in `newer`, and the person's text is kept in `current`. */
  | 'stale'
  /** The save did not happen (offline, or refused): kept, and tried again. */
  | 'error';

export interface State {
  readonly status: Status;
  readonly version: number;
  readonly current: Content;
  readonly newer?: { readonly version: number } & Content;
  readonly error?: string;
}

/** The browser's storage as far as this uses it. */
export interface Keeping {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface Options {
  /** The draft as it was loaded. */
  readonly draft: { readonly id: string; readonly version: number } & Content;
  readonly save: (version: number, content: Content) => Promise<SaveAnswer>;
  readonly onChange: (state: State) => void;
  readonly storage?: Keeping | undefined;
  /**
   * Who the kept text is the person's own: their id, from the session. It is written with the text and a kept text is only offered back to the person it
   * was kept for, so that a browser two people sign in at cannot offer one's unsaved text to the other. `forgetKept` still clears every kept text at once.
   */
  readonly keptBy?: string | undefined;
  /** How long after typing stops a save is made. */
  readonly delayMs?: number;
  readonly timers?: {
    set(run: () => void, ms: number): unknown;
    clear(handle: unknown): void;
  };
}

const same = (one: Content, other: Content) => JSON.stringify(one) === JSON.stringify(other);

export class Autosave {
  private saved: Content;
  private version: number;
  private current: Content;
  private status: Status = 'saved';
  private newer: State['newer'];
  private error: string | undefined;
  private timer: unknown;
  private inFlight = false;
  private readonly key: string;
  private readonly delay: number;
  /** Text kept from before the page was opened, for the person to take back, if it differs from what was loaded. */
  readonly recovered: Content | undefined;

  constructor(private readonly options: Options) {
    this.saved = { fields: options.draft.fields, body: options.draft.body };
    this.current = this.saved;
    this.version = options.draft.version;
    this.key = `${KEPT_PREFIX}${options.draft.id}`;
    this.delay = options.delayMs ?? 3000;
    this.recovered = this.recover();
  }

  private recover(): Content | undefined {
    try {
      const raw = this.options.storage?.getItem(this.key);
      if (!raw) return undefined;
      const kept = JSON.parse(raw) as { who?: unknown; version?: unknown; content?: Content };
      // Unsaved text is the person's: text kept for someone else is never offered, only written over.
      if (kept.who !== this.options.keptBy) return undefined;
      // Only text typed on the version that was loaded: on another, the draft has moved on and the text would be put over newer work.
      if (kept.version !== this.version || !kept.content || same(kept.content, this.saved))
        return undefined;
      return kept.content;
    } catch {
      return undefined;
    }
  }

  private keep(): void {
    try {
      if (same(this.current, this.saved)) this.options.storage?.removeItem(this.key);
      else {
        this.options.storage?.setItem(
          this.key,
          JSON.stringify({
            who: this.options.keptBy,
            version: this.version,
            content: this.current,
          }),
        );
      }
    } catch {
      // Storage missing or full: the text is still in the page, and a save still goes to the server.
    }
  }

  private emit(): void {
    this.options.onChange({
      status: this.status,
      version: this.version,
      current: this.current,
      ...(this.newer ? { newer: this.newer } : {}),
      ...(this.error ? { error: this.error } : {}),
    });
  }

  private schedule(): void {
    const timers = this.options.timers;
    if (this.timer !== undefined) (timers?.clear ?? clearTimeout)(this.timer as never);
    this.timer = (timers?.set ?? ((run, ms) => setTimeout(run, ms)))(
      () => void this.flush(),
      this.delay,
    );
  }

  /** The person changed something: kept at once, saved a few seconds after they stop. */
  edit(content: Content): void {
    this.current = content;
    if (same(content, this.saved)) {
      if (this.status === 'dirty') this.status = 'saved';
    } else if (this.status !== 'stale') {
      this.status = 'dirty';
      this.schedule();
    }
    this.keep();
    this.emit();
  }

  /** Saves now, as on leaving the page. Nothing happens where nothing is unsaved, a save is under way, or a newer draft awaits a choice. */
  async flush(): Promise<void> {
    if (this.timer !== undefined) {
      (this.options.timers?.clear ?? clearTimeout)(this.timer as never);
      this.timer = undefined;
    }
    if (this.inFlight || this.status === 'stale' || same(this.current, this.saved)) return;
    this.inFlight = true;
    this.status = 'saving';
    this.emit();
    const sent = this.current;
    let answer: SaveAnswer;
    try {
      answer = await this.options.save(this.version, sent);
    } catch {
      answer = { ok: false, error: 'The save did not reach the server. It will be tried again.' };
    }
    this.inFlight = false;
    if (answer.ok) {
      this.saved = sent;
      this.version = answer.draft.version;
      this.error = undefined;
      // Typed while the save was on its way: another save follows.
      if (same(this.current, sent)) this.status = 'saved';
      else {
        this.status = 'dirty';
        this.schedule();
      }
    } else if (answer.newer) {
      this.status = 'stale';
      this.newer = answer.newer;
      this.error = answer.error;
    } else {
      this.status = 'error';
      this.error = answer.error;
      this.schedule();
    }
    this.keep();
    this.emit();
  }

  /** Takes the newer draft in place of the person's text, which is dropped by their choice. */
  useTheirs(): void {
    if (!this.newer) return;
    this.saved = { fields: this.newer.fields, body: this.newer.body };
    this.current = this.saved;
    this.version = this.newer.version;
    this.newer = undefined;
    this.error = undefined;
    this.status = 'saved';
    this.keep();
    this.emit();
  }

  /** Keeps the person's own text over the newer draft, on its version, and saves it: their choice, so nothing is lost by accident. */
  async keepMine(): Promise<void> {
    if (!this.newer) return;
    this.version = this.newer.version;
    this.saved = { fields: this.newer.fields, body: this.newer.body };
    this.newer = undefined;
    this.error = undefined;
    this.status = 'dirty';
    await this.flush();
  }

  /** Takes back the text kept from before the page was opened. */
  takeRecovered(): void {
    if (this.recovered) this.edit(this.recovered);
  }

  /** Stops the clock, for when the page is left. */
  dispose(): void {
    if (this.timer !== undefined) (this.options.timers?.clear ?? clearTimeout)(this.timer as never);
    this.timer = undefined;
  }
}

/** What kept text is called, so that it can all be found again. */
export const KEPT_PREFIX = 'plainwrite:draft:';

/**
 * Forgets every text this browser kept for a draft. Done when a person signs out: unsaved text is their content, and the next person to use the
 * browser must not find it (or be offered it back). Never throws: storage may be missing or blocked.
 */
export function forgetKept(
  storage: (Keeping & { readonly length: number; key(index: number): string | null }) | undefined,
): void {
  try {
    if (!storage) return;
    const names: string[] = [];
    for (let at = 0; at < storage.length; at++) {
      const name = storage.key(at);
      if (name?.startsWith(KEPT_PREFIX)) names.push(name);
    }
    for (const name of names) storage.removeItem(name);
  } catch {
    // Nothing to forget where nothing can be read.
  }
}
