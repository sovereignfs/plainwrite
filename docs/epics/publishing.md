# Epic 7: Drafts and publishing

## Status

⏳ In progress.

## Overview

Work in progress lives in Plainwrite; publishing turns it into one commit. Nothing is overwritten that changed elsewhere without the person
choosing so.

## Related

[`DESIGN.md`](../../DESIGN.md) §7.5, §8, §9, §10

## Tasks

#### ✅ 7.1 — Drafts

**Goal:** an entry's unpublished changes, saved as the person types. **Design:** §8. **Depends on:** 6.2, 3.2.

**Technical:** `draft`, one per entry per project (`DESIGN.md` §8); the base blob SHA recorded when it begins; autosave with the
draft's version, a save on a newer version refused and shown; unsaved text kept in the browser (try/catch, never relied on) until a save succeeds;
discard.

**Accepts when:** two members editing one draft at once never lose either's text, a draft records its base SHA, and a discarded draft leaves no row
or file.

**Done:** `src/drafts/store.ts` holds every statement to the person's membership (start, read, list, save on a version, plan, rebase, ready,
discard); `service.ts` begins a draft from the file as the branch has it, recording its blob (an entry already drafted is given back, and the
project's limit never shuts anyone out of it), saves within the limits of body and fields, and plans a rename or a deletion; the seven actions
of `app/projects/draft-actions.ts` are in `src/access/routes.ts` and called as each role. `autosave.ts` is the browser's half, framework-free:
a save a few seconds after typing stops and on leaving, on the version the text began from, the newer draft shown beside the person's own text
(which is kept until they choose), and unsaved text kept in `localStorage` inside `try` until a save succeeds; `use-autosave.ts` is its hook. A
draft's `fields` are the entry's whole fields as they will be written, so that publishing can work out what changed against the file.

#### 📋 7.2 — New, renamed and deleted entries

**Goal:** drafts that make, move and remove files. **Design:** §7.5. **Depends on:** 7.1.

**Technical:** `draft.kind`; a new entry's path from `create.filename` at publish; a move as removal and addition in the same change set; a
deletion offering to remove from the site's branch the entry's media that no other entry uses.

**Accepts when:** each kind builds the change set expected, and a new entry whose path exists by publish is a conflict.

#### ✅ 7.3 — Media

**Goal:** the project's library: upload, list, show and insert media. **Design:** §9. **Depends on:** 4.4.

**Technical:** `src/media/`: size, kind (by bytes) and safe names; the path under `media.folder`; an upload as one commit of one file to
`plainwrite/media` through 4.4, the branch begun at the first upload with no history of the site's, the message starting with `[skip ci]`, the author
and token as for a publish (4.3); editors and owners only, in `src/access/routes.ts`; the listing from the media folder on both branches, saying which
files are on the site; files served through the provider with `Cache-Control` by SHA; the reference written as `relative` or `public` (a relative one
is written again from the entry's final path at publish, `DESIGN.md` §9).

**Accepts when:** an upload makes one commit on the media branch and none on the site's, every member sees the file at once, a contributor cannot
upload, its reference is what Astro needs to build it (checked against the spike's site), a file that is not an image is refused, and a private
repository's image shows with no request to GitHub from the browser.

**Done:** `src/media/` holds the pure parts (`kinds.ts`: an image's kind by its bytes, SVG refused since it can carry script; `names.ts`:
safe names, numbering, the path under `media.folder`; `reference.ts`: the reference written for `relative` or `public`, and the file a
reference points at; `library.ts`: the two branches' listing, each file saying `on-site`, `not-on-site` or `differs`) and `service.ts` the
upload (one commit of one file on `plainwrite/media`, `[skip ci]`, the member as author and the token's account as committer, read again once
if the branch moves), the listing and the serving of a file, which answers only a blob the library lists and only as the image its bytes
are. The upload is `uploadMediaAction` and the serving `/projects/[projectId]/media/[sha]`, both in `src/access/routes.ts` and called by
`access.test.ts` as each role. The media page and its grid are task 8.2.

#### 📋 7.4 — Publish

**Goal:** one or more drafts as one commit, or nothing. **Design:** §10.1. **Depends on:** 7.2, 7.3, 4.4, 6.3, 2.5.

**Technical:** `src/publish/`: validate every draft (6.3); build the change set (pure), with the library's files its entries refer to, and relative
references written from each entry's final path (`DESIGN.md` §9); check base SHAs against the head (7.5); write through 4.4 with the author of §11.5
and the token chosen by 4.3; on "branch moved", retry once if the new commits touch none of the drafts' files (`DESIGN.md` §10.1); record `publish`;
delete published drafts; start 4.5's polling. Several drafts publish in one commit (`DESIGN.md` §10.1).

**Accepts when:** a publish of a post with two images makes one commit on the site's branch holding exactly those three files, a failure injected at
each step leaves the branch and the drafts as they were, and a contributor cannot publish.

#### 📋 7.5 — Conflicts

**Goal:** a change made elsewhere is shown, and the person chooses. **Design:** §10.2. **Depends on:** 7.4, 13.2.

**Technical:** `src/publish/compare.ts`, pure: fields by base, draft and new value; the body by a three-way merge, clean hunks applied; a deleted
file kept or discarded; resolving moves the base SHA. The screen uses 13.2's compare view.

**Accepts when:** a hand-made table of cases (one field each side, the same field both sides, body hunks that merge and that clash, a deleted
file, a new path taken) gives the expected screens and results, and nothing is written until all are resolved.

#### ✅ 7.6 — Ready for review

**Goal:** a contributor tells editors a draft is ready. **Design:** §8, §13.2. **Depends on:** 7.1.

**Technical:** `draft.ready`, set by its writer, cleared by any edit; a notice to the project's editors (Plainwrite's bell alone; core's through
9.1); the Drafts page shows ready first. Kept to a flag (`DESIGN.md` §8); full review is phase 2.

**Accepts when:** marking a draft ready notifies each editor once, and an edit after it clears the mark.

**Done:** `markReady` (`src/drafts/ready.ts`) sets the flag and raises a `draft-ready` notice for each owner and editor but the one who marked it,
in one transaction, once for each time it is set; any save, plan or rebase clears it. The list puts the marked drafts first. Where a notice is
shown is the bell (8.1) and, hosted, core's (9.1).
