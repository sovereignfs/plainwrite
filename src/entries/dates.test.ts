import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse, type SchemaOptions } from 'yaml';
import { dateText, instantOf } from './dates';

/** How Astro reads frontmatter's YAML (`@astrojs/internal-helpers`, `yaml.ts`, 2026-11-27). */
const ASTRO: SchemaOptions = { schema: 'core', customTags: ['timestamp'], merge: true };

/** [what the field is given, what the file has, whether the collection's form has a time, what is written] */
const CASES: [string, unknown, boolean, string][] = [
  // A date alone stays one.
  ['2024-03-02', '2022-07-08', false, '2024-03-02'],
  ['2024-03-02T00:00', '2022-07-08', true, '2024-03-02'],
  ['2024-03-02T09:05', '2022-07-08', true, '2024-03-02T09:05:00'],
  ['2024-03-02T00:00:00Z', '2022-07-08', true, '2024-03-02T00:00:00Z'],
  // A day given alone keeps the file's time and offset.
  ['2024-03-02', '2022-07-08T00:00:00Z', false, '2024-03-02T00:00:00Z'],
  ['2024-03-02', '2022-07-08 15:04:05 +05:30', false, '2024-03-02 15:04:05 +05:30'],
  // The separator, the seconds, the fraction and the offset are the file's.
  ['2024-03-02T11:30', '2022-07-08T10:00:00+05:30', true, '2024-03-02T11:30:00+05:30'],
  ['2024-03-02T11:30', '2022-07-08 10:00:00', true, '2024-03-02 11:30:00'],
  ['2024-03-02T11:30', '2022-07-08t10:00', true, '2024-03-02t11:30'],
  ['2024-03-02T11:30:09', '2022-07-08T10:00', true, '2024-03-02T11:30:09'],
  ['2024-03-02T11:30', '2022-07-08T10:00:00.000Z', true, '2024-03-02T11:30:00.000Z'],
  ['2024-03-02T11:30:00.25', '2022-07-08T10:00:00.000Z', true, '2024-03-02T11:30:00.250Z'],
  ['2024-03-02T11:30:00.1234', '2022-07-08T10:00:00.000Z', true, '2024-03-02T11:30:00.1234Z'],
  // A moment given with another offset is the same moment in the file's.
  ['2024-03-02T06:00:00Z', '2022-07-08T10:00:00+05:30', true, '2024-03-02T11:30:00+05:30'],
  ['2024-03-02T01:00:00Z', '2022-07-08T10:00:00-05:00', true, '2024-03-01T20:00:00-05:00'],
  ['2024-12-31T23:30:00-01:00', '2022-07-08T10:00:00Z', true, '2025-01-01T00:30:00Z'],
  ['2024-03-02T11:30:00+02:00', '2022-07-08T10:00:00', true, '2024-03-02T11:30:00+02:00'],
  // Not ISO in the file, or nothing: the collection's form.
  ['2024-03-02', 'Jul 08 2022', false, '2024-03-02'],
  ['2024-03-02T00:00', '11 October 2023', false, '2024-03-02'],
  ['2024-03-02T11:30', 'Jul 08 2022', true, '2024-03-02T11:30:00'],
  ['2024-03-02', undefined, false, '2024-03-02'],
  ['2024-03-02', null, true, '2024-03-02T00:00:00'],
  ['2024-03-02T11:30Z', undefined, true, '2024-03-02T11:30:00Z'],
  // What says nothing new changes nothing.
  ['2022-07-08', '2022-07-08T10:00:00Z', false, '2022-07-08T10:00:00Z'],
  ['2022-07-08T10:00', '2022-07-08T10:00:45+05:30', true, '2022-07-08T10:00:45+05:30'],
  ['2022-07-08T04:30:00Z', '2022-07-08T10:00:00+05:30', true, '2022-07-08T10:00:00+05:30'],
  ['2022-07-08', '2022-7-8', false, '2022-7-8'],
  ['2022-07-08T00:00', '2022-07-08', true, '2022-07-08'],
];

describe('a date in the form of the file', () => {
  it.each(CASES)('given %s over %s (time: %s) writes %s', (given, current, withTime, written) => {
    expect(dateText(given, current, withTime)).toBe(written);
  });

  it('is a date to the reader Astro uses, wherever it is newly written', () => {
    for (const [given, , withTime, written] of CASES.filter(([, current]) => !current)) {
      const read = parse(`k: ${dateText(given, undefined, withTime)}`, ASTRO) as { k: unknown };
      expect(read.k, written).toBeInstanceOf(Date);
    }
  });

  it.each([
    '',
    'today',
    '08/07/2022',
    'Jul 08 2022',
    '2024-02-30',
    '2024-13-01',
    '2024-03-02T24:00',
    '2024-03-02T10:60',
    '2024-03-02T10:00:60',
    '2024-03-02T10:00+25:00',
    '2024-03-02 junk',
  ])('is not made of %j', (given) => {
    expect(dateText(given, '2022-07-08', false)).toBeUndefined();
  });
});

describe('when a date in a file is', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each<[string, string]>([
    ['2022-07-08', '2022-07-08T00:00:00.000Z'],
    ['2022-7-8', '2022-07-08T00:00:00.000Z'],
    ['2022-07-08T15:04', '2022-07-08T15:04:00.000Z'],
    ['2022-07-08 15:04:05.25', '2022-07-08T15:04:05.250Z'],
    ['2022-07-08T15:04:05Z', '2022-07-08T15:04:05.000Z'],
    // An offset may take it to another day, another month, another year.
    ['2023-01-01T01:00:00+05:30', '2022-12-31T19:30:00.000Z'],
    ['2022-12-31 23:00 -0200', '2023-01-01T01:00:00.000Z'],
    ['0099-03-01', '0099-03-01T00:00:00.000Z'],
    ['Jul 08 2022', '2022-07-08T00:00:00.000Z'],
    ['July 8, 2022', '2022-07-08T00:00:00.000Z'],
    ['Sept 1 2022', '2022-09-01T00:00:00.000Z'],
    ['8 July 2022', '2022-07-08T00:00:00.000Z'],
    ['11 oct. 2023', '2023-10-11T00:00:00.000Z'],
    [' 2022-07-08 ', '2022-07-08T00:00:00.000Z'],
  ])('reads %j, the same wherever the server is', (text, moment) => {
    for (const zone of ['UTC', 'Pacific/Kiritimati', 'America/Los_Angeles']) {
      vi.stubEnv('TZ', zone);
      expect(new Date(instantOf(text) ?? Number.NaN).toISOString(), zone).toBe(moment);
    }
  });

  it.each([
    '',
    'soon',
    '2022',
    '08/07/2022',
    '2022-02-30',
    'Feb 30 2022',
    'Julyy 8 2022',
    'Smarch 8 2022',
    '8 July',
    'Fri Jul 08 2022',
  ])('reads nothing of %j', (text) => {
    expect(instantOf(text)).toBeUndefined();
  });
});
