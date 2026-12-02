# Epic 6: Entries

## Status

⏳ In progress.

## Overview

A collection's entries, read from the repository, and the two halves of editing one: its fields in a form and its body in an editor. Reading and
writing a file is pure and faithful: what was not edited comes back byte for byte.

## Related

[`DESIGN.md`](../../DESIGN.md) §6.2, §7

## Tasks

#### ✅ 6.1 — Finding entries

**Goal:** a collection's entries, with the fields its list shows. **Design:** §7.1. **Depends on:** 4.1, 5.2.

**Technical:** the head's tree matched against each collection's `folder` and `pattern`; an entry's id as Astro's `glob()` makes it (from the
spike); `summary` and `sort` fields read per blob and cached; a filter by text over what is read.

**Accepts when:** the spike's sites list the same entries, with the same ids, as Astro builds, and a second listing at an unchanged head reads
nothing again.

**Done as** (2026-11-29): `src/entries/find.ts` (`findEntries`), and `service.ts` (`viewEntries`), which gives any member a collection's list, read
with the owner's token; no screen calls it yet. The pattern is matched by tinyglobby 0.2.17, which Astro 7.4 globs with, run over the paths of the
tree's listing (`match.ts`); only `.md` and `.mdx` are listed. Reading the model (`readSite`) now asks a tree for no folder, so that of a tree too
large to list at once only the collections' folders are read for a list. Ids are `id.ts`, with `slug()` of github-slugger 2.0.0 (ISC) copied into
`github-slug.ts`. Each file is read once for the whole of its frontmatter, kept in `repo_cache` as `entry` under its blob SHA, so a changed `summary`
or `sort` reads nothing; six are asked of GitHub at once, and a listing GitHub stops answering goes on from what it had read. Dates are ordered by
when they are, ISO or in words, taken as UTC where they say no offset (`dates.ts`); entries without the sort's value come last. **How it was
checked,** against the fake GitHub: the blog config of `src/testing/astro/`, drafted into a model, lists the paths and ids that the spike recorded
from Astro's builds; Starlight's lists what its loader's pattern takes, whose ids the spike did not record one by one. What is left out (`!`, dot
names, `.markdown`) rests on Astro 7.4.13's source, read from the npm cache, and on tinyglobby run over a folder on disk. No new build was made.
**Where it may differ from Astro,** each listed under its path's id or left out: a `slug` in TOML frontmatter, in frontmatter over 64 KB or in a file
over 5 MB is not read; Markdoc's `.mdoc` is not listed; Astro follows a symbolic link on its disk, and Plainwrite never does (§7.1). A tree's listing
over 4 MB is not kept (4.1), so such a repository's tree is read at each listing.

#### ✅ 6.2 — Reading and writing an entry's file, faithfully

**Goal:** fields and body out of a file, and back in, changing only what was edited. **Design:** §7.2. **Depends on:** 1.2.

**Technical:** `src/entries/file.ts`, pure: frontmatter split; a YAML library keeping the document (order, comments, quoting, unknown keys);
dates written in the field's existing form; body kept as bytes unless edited; line endings, final newline and BOM kept. A corpus of real entries
from public Astro sites and themes (licences checked, kept as fixtures).

**Accepts when:** every entry of the corpus reads and writes back unedited byte for byte, and a one-field edit changes only that field's line(s).

**Done as** (2026-11-29): `src/entries/file.ts` (`readEntry`, `writeEntry`), pure, on the `yaml` library the app already had. The library says where
each node stands, and its document is never written out again, since that changes indentation, spacing, folding and line breaks: only the text of the
nodes that changed is replaced (`frontmatter.ts`), and the result is read again and must say exactly what was meant. Frontmatter is found where
Astro's own reader finds it. An edit gives each changed field's whole new value, `undefined` removing it; a list keeps the lines of the items it keeps
or moves, and a group is edited key by key. A date is written in the file's form (`dates.ts`), the collection's fields saying which values are dates,
and stays of the kind Astro reads: a text, a date in words among them, stays a text, and a date a date; a new one is written bare, a date to Astro. An
edited body takes the file's line breaks, and the file ends as it did. The corpus is 89 entries of 11 public sites and themes, 10 MIT and one
Apache-2.0, with their licences (`src/testing/corpus/`): each is written back unedited byte for byte, also with CRLF, a byte order mark, with and
without a final newline and with spaces after the dashes; and, as it is and with CRLF and a byte order mark, with each field edited and removed, one
added and the body edited. **Refused, never guessed:** a file that is not UTF-8; a field edit where the frontmatter is TOML, faulty YAML, not a
mapping, over 64 KB or nested too deeply; a change to a value that an alias repeats; a list or group in brackets, with a comment inside, that gains or
loses items; and any other change whose result would not read back as it was meant. **For the tasks that use it:** the body begins right after the
closing dashes, the empty line there included, so an editor gives that back (6.5); and a form gives back only what the person changed, or a date
exactly as read, since another spelling of a date in words is written as ISO (6.4).

#### ✅ 6.3 — Field validation

**Goal:** one pure validator for the form and the publish. **Design:** §6.2. **Depends on:** 5.2.

**Technical:** `src/entries/validate.ts`, compiled from a collection's fields: required, types, `min`/`max`, choices, list items, references
existing (a site's build does not fail on a missing one, so this is the only check), image paths relative for `image()` fields (`DESIGN.md`
§6.2); messages that name the field.

**Accepts when:** a table of cases per type passes, and the same draft gives the same answer in the browser and on the server.

**Done as** (2026-11-29): `src/entries/validate.ts` (`validateFields`), pure, given a collection's fields, a draft's values and the ids of the entries
a `reference` may name. A value is missing where there is none or it is `null`; an empty text and an empty list are values, as a site's schema has
them, so the form (6.4) leaves out a field whose control is emptied. A date is ISO or in words with an English month, read as `dates.ts` reads it and
never by the engine. `step` is the control's, and not checked. A reference is refused where its collection's ids are not given. A field the model does
not name is not looked at; a hidden one is. A message names the field, with its group and its item's place, and holds nothing of the value. One table
of cases (`validate.cases.ts`) is run by the unit tests and, from the module's own source, by a browser test in Chromium and WebKit
(`e2e/validation.spec.ts`). **Where it may differ from a site's build:** it refuses a number written as text, which `z.coerce.number()` takes, and a
date in another form that JavaScript reads, though a file already holds it; it takes `null` for a field that is not required, which a schema without
`.nullable()` refuses; and whether an image's file is there is left to the publish.

#### ✅ 6.4 — The field form

**Goal:** a form made from a collection's fields. **Design:** §6.2, §14. **Depends on:** 6.3.

**Technical:** one control per type from `@sovereignfs/ui`; `object` as a group, `list` as a sortable list, `reference` as a searchable choice of
the other collection's entries, `image` as 7.3's picker; `hidden` fields kept and not shown; errors from 6.3 beside their fields.

**Accepts when:** every type of §6.2 is edited with a keyboard, at a phone's width, and a field it does not show survives a save.

**Done:** `app/projects/field-form.tsx` and the pure `src/entries/form.ts`; an `image` field takes the project's library through
`src/editor/library-picker.tsx` (`libraryImagePicker`: its path as text and a way to choose from the grid, writing the reference the site's
`media.reference` asks for), which is 7.3's picker. Every control is a native one or the design system's; a list is reordered with buttons. The
page that puts the form beside the editor is 8.3.

#### ✅ 6.5 — The body editor

**Goal:** a rich Markdown editor that never changes what it was not asked to. **Design:** §7.3. **Depends on:** 13.1, 6.2.

**Technical:** `@sovereignfs/ui`'s editor (13.1) with the Markdown view; the faithfulness test on opening (parse and serialise; differ → rich view
read only, with the reason); images through 7.3.

**Accepts when:** the corpus of 6.2 is opened: those the rich editor holds open in it and round-trip, the others open in the Markdown view with a
reason, and no body loses a byte unedited.

**Done:** `src/editor/body.ts` (`openBody`) asks the design system's own `checkMarkdownRoundTrip` of a body and says which editor it opens in:
rich where it is held byte for byte, otherwise Markdown with its reasons in words, the first five and a count of the rest. The test
(`src/editor/body.test.ts`) runs it over every Markdown body of the corpus and requires both outcomes to occur. `BodyEditor` gives the editor
the body as it is, decides the view once when it is opened, and passes on a text only when the person changed it (the editor's own promise,
tested in `sovereign`); its images are drawn from the project's media route only for a source that names a library file. The rich editor is
loaded in the browser alone, and its ProseMirror and `mdast` peers are Plainwrite's dependencies.

#### ✅ 6.6 — MDX in the source editor

**Goal:** `.mdx` entries edited as source beside the field form. **Design:** §7.4. **Depends on:** 13.2, 6.2.

**Technical:** `@sovereignfs/ui`'s source editor (13.2) with MDX highlighting; no parse of the MDX beyond the frontmatter.

**Accepts when:** an MDX entry with components and imports is edited and written back with only the edited lines changed.

**Done:** an `.mdx` body always opens in `SourceEditor` with MDX colours (`openBody(body, 'mdx')` is `source`, whatever the body holds, and the MDX
is not parsed); the editor writes only the lines that were edited, byte for byte, as its own tests hold. Every MDX body of the corpus is opened
in `body.test.ts`.
