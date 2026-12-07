# Epic 8: Screens

## Status

✅ Built; the owner's walk of journeys 1 to 5 is the leg's gate (`docs/workstreams/0001-mvp.md`).

## Overview

The screens of `DESIGN.md` §14, in the suite's frame. Each task lands once the behaviour under it exists; until then earlier tasks test through
routes and plain pages.

## Related

[`DESIGN.md`](../../DESIGN.md) §14 · Shopper's `DESIGN.md` §16.2 (the frame) · `sovereign`'s `docs/design-system.md`

## Tasks

#### ✅ 8.1 — The frame and home

**Goal:** `AppFrame` around every signed-in page, and the person's projects. **Design:** §14. **Depends on:** 3.1, 2.1.

**Technical:** `@sovereignfs/ui`'s `AppFrame`, `Header`, `AppSidebar`, `UserMenu`, the launcher in suite mode and the bell, as Shopper's; home's
project tiles with build state (once 4.5) and drafts' count; page titles.

**Accepts when:** home works at both widths, in light and dark, with a keyboard, and shows an empty state with _New project_.

**Done:** `src/frame/` makes `AppFrame` the frame of every signed-in page: the wordmark, the person's menu (Account, Security, Sign out), and the sidebar's
places as data (`blocks.ts`, tested: _Home_ first in every sidebar, then home lists the projects, a project its collections, drafts with how
many are ready, media, history, and for the owner settings, for an editor their own token). Each page draws itself in its frame (`HomeFrame`,
`ProjectFrame`), so that a role changed by a hand-over is never shown a stale sidebar, and every page's body is the frame's `Page`, the design
system's container at core's launcher's width. Home lists each project with its description, its drafts and the build its newest publish last
said (`summaries`: Plainwrite's own records, so home asks GitHub nothing). _New project_ — home's dashed tile, its empty state's button and the
sidebar's action — opens a dialog of the frame's (`app/projects/new/dialog.tsx`) over the page it was opened from, with the form `/projects/new`
keeps as a page for a link opened on its own; the dialog closes when the page changes, the project just made among them, and forgets what was
typed, the token with it. The bell is given whatever the way in, and the launcher only in suite mode (2.2, 9.1): `GET /api/account/apps` asks
core as the signed-in person, with their own refresh token, and `launcher-apps.ts` holds the answer to what a page may draw — a name cut to a line, an address to open
only over http(s), an icon only from core's own origin, and Plainwrite itself left out of its own launcher — kept on the device per account so the launcher
opens with no network, and forgotten when the person signs out; a core that cannot answer changes nothing but that call, and a Plainwrite that runs alone is
not found at that address and draws no launcher (`e2e/launcher.spec.ts`, `launcher-apps.test.ts`). The avatar is the person's picture where core has one, and the address
is taken only when it is one on core's own origin (`src/auth/core-links.ts`, tested) — the one image a page shows from beyond this
app, and the policy admits that origin for images alone (`src/security/csp.ts`, `proxy.ts`) — and their initials where it does not, which is every account
of a Plainwrite that runs alone. The wordmark is `plainwrite.`, the suite's mark pattern, in
`src/frame/Wordmark.module.css` as a link whose accessible name is the app's proper name while the mark itself is hidden from a reader. That name is written
once, in `src/brand.ts`, and read from there by every other place that shows it — the auth cards, the manifest, the install prompts, what core and GitHub are
told — held to that by `src/brand.test.ts`; and a page title is the page's own name and the app's, `%s · Plainwrite`, so a fixed page names itself while a
page whose name comes only from its data says the app's name alone until its name is read for the title too, as the home does too, being in the root
segment where a page takes the layout's title and not its template. `e2e/brand.spec.ts` shows the mark and the titles in a browser. A page for no one in
particular — an address with nothing at it — is drawn in `PlainFrame` (`Header` with the wordmark, and the page): the shell root `#sv-app-shell` that the
overlays portal into, publishing the header's height they stop below, which a bare page outside a frame has neither of; `e2e/frame.spec.ts` holds both frames
to that, and `src/frame/no-fork.test.ts` holds what the design system owns: no width asked for in the app, no header or sidebar drawn outside
`src/frame/`, the shell's names not restated outside the frame, and no CSS reaching into the package's internals instead of using its tokens. What §14
leaves open is in §21.

#### ✅ 8.2 — A project and a collection

**Goal:** the project's sidebar, its head's build state, and a collection's list. **Design:** §14. **Depends on:** 8.1, 6.1, 4.5, 7.3.

**Technical:** sidebar of collections, _Drafts_, _Media_, _History_, _Settings_; the list from `summary` and `sort`, draft marks, the filter, _New_;
the library page (7.3), where every member browses and editors and owners upload.

**Accepts when:** journey 2's first steps work in a browser on the fake GitHub.

**Done:** a project's page (head build state and the site's link, collections, drafts; since, every entry in one table, below), a collection's
list (its `summary`, a mark and _Continue_ on an entry with a draft, a filter, _New_), the Drafts page, the library page (every member browses,
editors and owners add; the note on hosts that build every branch) and the History page. Journey 2 is `e2e/journeys.spec.ts`.

**Since:** the project's page lists every collection's entries in one table
(`EntriesTable`, the design system's `DataTable`) from `viewSite` with `entries` and the project's drafts (`projectEntries`,
`src/entries/overview.ts`): each entry's title and date are read from its whole frontmatter when its list is made, so the table needs no field the
collection's `summary` leaves out. Reading the model also keeps the site's engine on the project (`recordEngine`, migration
`0012_add_project_engine`), which home's tile shows beneath its divider in place of the person's role. The project's page offers none of the
sidebar's places again and does not write out the person's role; the browser tests reach a place by its address and tell a role by what it
may open (`expectRole`, `e2e/helpers.ts`). A collection's list is the same table (`EntriesTable` with `collection`), a column for each `summary`
field its title and date do not say (`summaryFields`), its drafts of new entries among its rows, and the filter a search box above it.

#### ✅ 8.3 — An entry

**Goal:** the field form and the body editor together. **Design:** §14. **Depends on:** 8.2, 6.4, 6.5, 6.6, 7.1, 7.3.

**Technical:** side by side on a desktop, stacked on a phone; _Publish_ or _Mark ready_ by role; _Discard draft_; the file's path and last commit;
save state shown.

**Accepts when:** journey 2 is written end to end on a phone width up to _Publish_.

**Done:** `app/projects/[projectId]/drafts/[draftId]/` is the entry: the field form and the body editor side by side from 64rem and one over the other
below, saved as the person types (the state is said: saved, saving, unsaved, someone else saved), _Publish_ or _Mark ready_ by role, _Discard draft_, a
rename, a deletion, the file's path and the blob it began from. A draft in conflict says so with the way to settle it; the text kept in the browser is
offered back. Written end to end on a phone's width in the journeys.

**Since:** the entry's heading is its title as it is typed (`titleFieldOf`), beneath the way back to the project and the collection, and the
top of the page — whether it is saved, _Publish_ or _Mark ready_, and _More_ with the rename (in a dialog), _Discard draft_ and the deletion —
is held there as the page scrolls. The title is drawn large above the body (the field form's `prominent`), the other fields beside it, and the
file's path and the blob the draft began from in a _File_ section beneath them.

#### ✅ 8.4 — Publish, conflicts and history

**Goal:** the publish dialog, its progress, the conflict screen and the project's history. **Design:** §10, §14. **Depends on:** 8.3, 7.4, 7.5.

**Technical:** what will be committed, the message, progress, then build state; §10.2's screen; history of publishes with who, what, commit and
build state.

**Accepts when:** journeys 2 and 4 work in a browser, and a failed build shows in history.

**Done:** the publish dialog (what will be committed, the message, progress, then the build with its link, and every problem or conflict said with a way to
mend it), the conflict screen (fields with the three values and a choice, the body in the design system's `MergeView`, a deleted file kept or discarded, a
taken path given another), and the history with each publish's build. Journeys 2 and 4 pass in four browsers; a failed build in history is
`status.test.ts`.

#### ✅ 8.5 — Project settings

**Goal:** the owner's settings. **Design:** §11.3, §12, §14. **Depends on:** 8.2, 4.3, 3.3, 3.4, 5.4.

**Technical:** repository and branch; the token (what may be shown of it), its check and replacement; **Share this token with members** and what it
means in words; the site's model as a form, each change committed; members, roles and invitations; hand-over; delete.

**Accepts when:** journeys 1, 3 and 5 work in a browser, and a contributor reaches none of these.

**Done:** the owner's pages (name, repository and token, sharing, the site's model, members, invitations, hand-over, deletion) are drawn in the project's
frame, and a contributor reaches none of them (`access.test.ts`, and `e2e/journeys.spec.ts` asks for the settings as one). Journeys 1, 3 and 5 are browser
tests.

#### ✅ 8.6 — Account settings

**Goal:** a person's own settings. **Design:** §14, §16. **Depends on:** 8.1, 2.5, 4.2.

**Technical:** name and email (read only in suite mode), commit identity, own tokens per project, sessions, export (9.2), deletion (2.4).

**Accepts when:** a member adds their own token to a project that is not shared and can then publish, and every item is reachable with a keyboard.

**Done:** the account page is in the frame, with the commit identity, the person's own token for each project they may publish to (which they have, never
what it is), sessions and password (Security), what the export holds, and deletion. Journey 5 is a member adding their own token and publishing. In suite mode the name and address are core's.
**Not tested:** that every item is reachable with a keyboard and in light and dark is by construction (native controls and the design system's, colour only
by its tokens), and is for the owner's walk.
