/**
 * **A date is written in the form the file already used** for that field (DESIGN.md §7.2): a date alone or with a time, its separator, its
 * seconds and its offset. Where the file has none, or one that is not ISO, it is written in the collection's form, which is always ISO,
 * since Astro reads any other date string in the build machine's local time (§6.2). No `Date` reads a string here: what a date says must not
 * turn on where the server is. Pure.
 */
const ISO =
  /^(\d{4})-(\d{1,2})-(\d{1,2})(?:([Tt]|[ \t]+)(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d*))?)?([ \t]*(?:[Zz]|[-+]\d{1,2}(?::?\d{2})?))?)?$/;

interface Clock {
  readonly hour: number;
  readonly minute: number;
  readonly second: number | undefined;
  readonly fraction: string | undefined;
}

interface Moment {
  /** `YYYY-MM-DD`. */
  readonly day: string;
  readonly clock: Clock | undefined;
  /** What stands between the day and the time. */
  readonly separator: string;
  /** The offset as written, with any space before it. */
  readonly zone: string | undefined;
}

const two = (n: number) => String(n).padStart(2, '0');

/** Minutes east of UTC. */
function offsetOf(zone: string): number {
  const found = /([-+])(\d{1,2})(?::?(\d{2}))?$/.exec(zone);
  if (!found) return 0;
  const [, sign, hours, minutes] = found;
  return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes ?? 0));
}

function utc(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  const date = new Date(Date.UTC(2000, 0, 1, hour, minute));
  // Not through `Date.UTC`, which takes a year below 100 for one of the 1900s.
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

function read(text: string): Moment | undefined {
  const found = ISO.exec(text);
  if (!found) return undefined;
  const [, year, month, day, separator, hour, minute, second, fraction, zone] = found;
  const [y, m, d] = [Number(year), Number(month), Number(day)];
  const date = utc(y, m, d);
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return undefined;
  const clock =
    hour === undefined
      ? undefined
      : {
          hour: Number(hour),
          minute: Number(minute),
          second: second === undefined ? undefined : Number(second),
          fraction,
        };
  if (clock && (clock.hour > 23 || clock.minute > 59 || (clock.second ?? 0) > 59)) return undefined;
  if (zone !== undefined && Math.abs(offsetOf(zone)) >= 24 * 60) return undefined;
  return { day: `${year}-${two(m)}-${two(d)}`, clock, separator: separator ?? 'T', zone };
}

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
/** `Jul 08 2022` and `July 8, 2022`. */
const MONTH_FIRST = /^([A-Za-z]{3,9})\.? +(\d{1,2}),? +(\d{4})$/;
/** `8 July 2022`. */
const DAY_FIRST = /^(\d{1,2}) +([A-Za-z]{3,9})\.?,? +(\d{4})$/;

/** A month's number from its English name, whole or cut short, from three letters. */
function monthOf(word: string): number | undefined {
  const said = word.toLowerCase();
  const at = MONTHS.findIndex((month) => month.startsWith(said));
  return at < 0 ? undefined : at + 1;
}

function inWords(text: string): number | undefined {
  const first = MONTH_FIRST.exec(text);
  const second = first ? null : DAY_FIRST.exec(text);
  if (!first && !second) return undefined;
  const month = monthOf((first?.[1] ?? second?.[2]) as string);
  const day = Number(first?.[2] ?? second?.[1]);
  if (month === undefined) return undefined;
  const date = utc(Number(first?.[3] ?? second?.[3]), month, day);
  return date.getUTCDate() === day ? date.getTime() : undefined;
}

/**
 * When a date in a file is, in milliseconds since the epoch, to put entries in order by: an ISO date, with or without a time, or a date in
 * words with an English month, as Astro's blog template writes it. One that says no offset is taken as UTC, whatever the server's own time.
 * Nothing for another text.
 */
export function instantOf(text: string): number | undefined {
  const moment = read(text.trim());
  if (!moment) return inWords(text.trim());
  const { clock, zone } = moment;
  const [year, month, day] = moment.day.split('-').map(Number) as [number, number, number];
  const minutes =
    (clock?.hour ?? 0) * 60 + (clock?.minute ?? 0) - (zone === undefined ? 0 : offsetOf(zone));
  const seconds = (clock?.second ?? 0) + Number(`0.${clock?.fraction || 0}`);
  // Added to the day's midnight, so that an offset may take it to the day before or after.
  return utc(year, month, day).getTime() + minutes * 60_000 + Math.round(seconds * 1000);
}

const digits = (fraction: string | undefined) => (fraction ?? '').replace(/0+$/, '');

const midnight = (clock: Clock) =>
  clock.hour === 0 && clock.minute === 0 && !clock.second && digits(clock.fraction) === '';

const MIDNIGHT: Clock = { hour: 0, minute: 0, second: 0, fraction: undefined };

function time(clock: Clock, seconds: boolean, fraction: string): string {
  const base = `${two(clock.hour)}:${two(clock.minute)}`;
  if (!seconds) return base;
  return `${base}:${two(clock.second ?? 0)}${fraction ? `.${fraction}` : ''}`;
}

/** The time as a new date has it: whole, since YAML takes a date and time without seconds for plain words. */
const whole = (clock: Clock) => time(clock, true, digits(clock.fraction));

/** Whether `given` says nothing that `had` does not, as closely as `given` says it. */
function saysNothingElse(given: Moment, had: Moment): boolean {
  if (given.day !== had.day) return false;
  const { clock, zone } = given;
  if (
    zone !== undefined &&
    (had.zone === undefined || offsetOf(zone) !== offsetOf(had.zone) || !had.clock)
  ) {
    return false;
  }
  if (!clock) return true;
  if (!had.clock) return midnight(clock);
  return (
    clock.hour === had.clock.hour &&
    clock.minute === had.clock.minute &&
    (clock.second === undefined || clock.second === (had.clock.second ?? 0)) &&
    (clock.fraction === undefined || digits(clock.fraction) === digits(had.clock.fraction))
  );
}

/** A time moved by so many minutes, with the day it then falls on. */
function moved(day: string, clock: Clock, minutes: number): { day: string; clock: Clock } {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const date = utc(y, m, d, clock.hour, clock.minute);
  date.setUTCMinutes(date.getUTCMinutes() + minutes);
  return {
    day: `${String(date.getUTCFullYear()).padStart(4, '0')}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}`,
    clock: { ...clock, hour: date.getUTCHours(), minute: date.getUTCMinutes() },
  };
}

/**
 * The text that writes `next` in a date field whose value in the file is `current`, `withTime` being the collection's form (a date and a
 * time, or a date alone); nothing where `next` is no ISO date. A day given alone changes the day and keeps the file's time; a time given
 * without an offset is the file's own offset's, and one given with another offset is turned into the file's, so that the moment is kept.
 */
export function dateText(next: string, current: unknown, withTime: boolean): string | undefined {
  const given = read(next);
  if (!given) return undefined;
  const had = typeof current === 'string' ? read(current) : undefined;

  if (!had) {
    if (!withTime && (!given.clock || (midnight(given.clock) && given.zone === undefined))) {
      return given.day;
    }
    return `${given.day}T${whole(given.clock ?? MIDNIGHT)}${given.zone?.trim() ?? ''}`;
  }
  if (saysNothingElse(given, had)) return current as string;

  if (!had.clock) {
    if (!given.clock || (midnight(given.clock) && given.zone === undefined)) return given.day;
    return `${given.day}T${whole(given.clock)}${given.zone?.trim() ?? ''}`;
  }

  let { day } = given;
  let clock = given.clock ?? had.clock;
  let zone = had.zone;
  if (given.clock && given.zone !== undefined) {
    if (had.zone === undefined) zone = given.zone.trim();
    else {
      const by = offsetOf(had.zone) - offsetOf(given.zone);
      if (by !== 0) ({ day, clock } = moved(day, clock, by));
    }
  }
  const precision = had.clock.fraction?.length ?? 0;
  const said = digits(clock.fraction);
  const fraction = said.length > precision ? said : said.padEnd(precision, '0');
  const seconds = had.clock.second !== undefined || Boolean(clock.second) || said !== '';
  return `${day}${had.separator}${time(clock, seconds, fraction)}${zone ?? ''}`;
}
