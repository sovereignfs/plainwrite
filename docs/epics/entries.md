# Epic 6: Entries

## Status

📋 Planned.

## Overview

A collection's entries, read from the repository, and the two halves of editing one: its fields in a form and its body in an editor. Reading and
writing a file is pure and faithful: what was not edited comes back byte for byte.

## Related

[`DESIGN.md`](../../DESIGN.md) §6.2, §7

## Tasks

#### 📋 6.1 — Finding entries

**Goal:** a collection's entries, with the fields its list shows. **Design:** §7.1. **Depends on:** 4.1, 5.2.

**Technical:** the head's tree matched against each collection's `folder` and `pattern`; an entry's id as Astro's `glob()` makes it (from the
spike); `summary` and `sort` fields read per blob and cached; a filter by text over what is read.

**Accepts when:** the spike's sites list the same entries, with the same ids, as Astro builds, and a second listing at an unchanged head reads
nothing again.

#### 📋 6.2 — Reading and writing an entry's file, faithfully

**Goal:** fields and body out of a file, and back in, changing only what was edited. **Design:** §7.2. **Depends on:** 1.2.

**Technical:** `src/entries/file.ts`, pure: frontmatter split; a YAML library keeping the document (order, comments, quoting, unknown keys);
dates written in the field's existing form; body kept as bytes unless edited; line endings, final newline and BOM kept. A corpus of real entries
from public Astro sites and themes (licences checked, kept as fixtures).

**Accepts when:** every entry of the corpus reads and writes back unedited byte for byte, and a one-field edit changes only that field's line(s).

#### 📋 6.3 — Field validation

**Goal:** one pure validator for the form and the publish. **Design:** §6.2. **Depends on:** 5.2.

**Technical:** `src/entries/validate.ts`, compiled from a collection's fields: required, types, `min`/`max`, choices, list items, references
existing (a site's build does not fail on a missing one, so this is the only check), image paths relative for `image()` fields (`DESIGN.md`
§6.2); messages that name the field.

**Accepts when:** a table of cases per type passes, and the same draft gives the same answer in the browser and on the server.

#### 📋 6.4 — The field form

**Goal:** a form made from a collection's fields. **Design:** §6.2, §14. **Depends on:** 6.3.

**Technical:** one control per type from `@sovereignfs/ui`; `object` as a group, `list` as a sortable list, `reference` as a searchable choice of
the other collection's entries, `image` as 7.3's picker; `hidden` fields kept and not shown; errors from 6.3 beside their fields.

**Accepts when:** every type of §6.2 is edited with a keyboard, at a phone's width, and a field it does not show survives a save.

#### 📋 6.5 — The body editor

**Goal:** a rich Markdown editor that never changes what it was not asked to. **Design:** §7.3. **Depends on:** 13.1, 6.2.

**Technical:** `@sovereignfs/ui`'s editor (13.1) with the Markdown view; the faithfulness test on opening (parse and serialise; differ → rich view
read only, with the reason); images through 7.3.

**Accepts when:** the corpus of 6.2 is opened: those the rich editor holds open in it and round-trip, the others open in the Markdown view with a
reason, and no body loses a byte unedited.

#### 📋 6.6 — MDX in the source editor

**Goal:** `.mdx` entries edited as source beside the field form. **Design:** §7.4. **Depends on:** 13.2, 6.2.

**Technical:** `@sovereignfs/ui`'s source editor (13.2) with MDX highlighting; no parse of the MDX beyond the frontmatter.

**Accepts when:** an MDX entry with components and imports is edited and written back with only the edited lines changed.
