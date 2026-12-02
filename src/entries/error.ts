/**
 * Why an entry's file could not be read or written. The message holds nothing of the file (no content, field value or path), so that it
 * may be logged (DESIGN.md §5.3).
 *
 * - `encoding`: the file is not UTF-8 text.
 * - `frontmatter`: a field was edited, and the frontmatter is one Plainwrite cannot read.
 * - `value`: a value that no file holds.
 * - `date`: a date field was given a text that is not an ISO date.
 * - `unwritable`: the edit cannot be made without changing more than what was edited.
 */
export type EntryErrorKind = 'encoding' | 'frontmatter' | 'value' | 'date' | 'unwritable';

const SAID: Record<EntryErrorKind, string> = {
  encoding: 'The file is not UTF-8 text.',
  frontmatter: 'The file’s frontmatter cannot be read, so its fields cannot be changed.',
  value: 'A value cannot be written to a file.',
  date: 'A date is written as 2026-01-31, with or without a time.',
  unwritable: 'The file cannot be changed there without changing more than what was edited.',
};

export class EntryError extends Error {
  constructor(
    readonly kind: EntryErrorKind,
    /** The field's name, where one field is at fault. */
    readonly field?: string,
  ) {
    super(SAID[kind]);
    this.name = 'EntryError';
  }
}
