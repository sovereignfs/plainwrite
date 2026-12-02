import type { BuildState } from '../provider/build-status';

/**
 * **Reading a build after a publish** (DESIGN.md §10.3): every few seconds for a few minutes, then not again, and not at all while the page
 * is hidden, since nobody sees it. It stops as soon as the build has an end (live or failed). Framework-free, so a test gives it a clock.
 */
export interface Polled {
  readonly state: BuildState;
}

export interface PollOptions<T extends Polled> {
  readonly read: () => Promise<T | undefined>;
  readonly onRead: (read: T) => void;
  /** Whether the page is shown; a read waits until it is. */
  readonly visible?: () => boolean;
  readonly everyMs?: number;
  readonly forMs?: number;
  readonly timers?: { set(run: () => void, ms: number): unknown; clear(handle: unknown): void };
  readonly now?: () => number;
}

/** Starts reading now, and returns what stops it. */
export function pollBuild<T extends Polled>(options: PollOptions<T>): () => void {
  const every = options.everyMs ?? 4000;
  const until = (options.now ?? Date.now)() + (options.forMs ?? 5 * 60_000);
  const timers = options.timers ?? {
    set: (run: () => void, ms: number) => setTimeout(run, ms),
    clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };
  let timer: unknown;
  let stopped = false;

  const next = () => {
    if (stopped || (options.now ?? Date.now)() >= until) return;
    timer = timers.set(() => void tick(), every);
  };
  const tick = async () => {
    if (stopped) return;
    if (options.visible && !options.visible()) return next();
    let read: T | undefined;
    try {
      read = await options.read();
    } catch {
      // A read that failed is tried again at the next turn; the person's page does not show an error for it.
    }
    if (stopped) return;
    if (read) {
      options.onRead(read);
      if (read.state === 'live' || read.state === 'failed') return;
    }
    next();
  };
  void tick();
  return () => {
    stopped = true;
    if (timer !== undefined) timers.clear(timer);
  };
}
