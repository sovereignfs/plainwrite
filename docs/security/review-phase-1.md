# Security review of phase 1 (0.1.0)

**Status:** accepted by the owner on 2026-12-02, which passes the gate of leg 9 (`docs/workstreams/0001-mvp.md`). Three findings were fixed and four were accepted
(see _The owner's decisions_ below); two checks, F8 and F9, are not defects and stay open until they can be made.\
The code was read again the same day and F10 to F15 followed: F11 to F15 are fixed, and **F10 is open, the owner's** (see _Follow-up_, at the end).\
**Date:** 2026-12-02\
**Reviewer:** Claude Code, which also wrote most of the code under review. That is a limit of this review, said plainly: a second pair of eyes, and a
person's, would find what the author does not. It reads the code and runs the tests; it is not a penetration test, and nothing here was tried against a
live instance or real GitHub beyond the sandbox run of 4.4.\
**Governs:** `DESIGN.md` §5.2, §5.3 and the rules of `AGENTS.md`; epic 10.3.

## What was looked at, and how

Each area below says what was read, what holds it (a test, a type, a statement), and what was found. The centre is the one the design names: tokens, the
commit, parsing a repository's files, media and access; then invitations, sign-in through core and deletion, and what phase 1 added since the first
design (the entry's screens, publishing, notices).

### 1. GitHub tokens

- **Stored sealed, bound to their row, never shown back.** `src/tokens/secret.ts` seals under the key ring with the row's id as context, and opens only
  in `withRepository` (`src/tokens/use.ts`, the one call of `openToken`). The `secret` column is named only by `src/tokens/*`, the deletion routines and
  the seed's removal. No page, route or action of `app/` mentions it, and what the screens are given is `TokenSummary` (account, kind, last four, times).
- **Only a provider holds one.** `githubProvider` is made in `src/tokens/provider.ts`; its callers get a `Provider`, never the token. A thrown
  `ProviderError` carries a kind, a status and GitHub's own sentence, and by construction nothing of the request.
- **Not in a row, response or log in any form.** `src/tokens/service.test.ts` plants a token and searches every answer of the
  services, every row of every table and everything written to the console for it as text, base64, base64url and hex. The server's only `console` lines
  (`grep` of `src/` and `app/`: five) name the database in use, a project's id or a kind of failure: none holds a token, a path or a person's address.
- **Sharing lends access, never a role.** `chooseToken` is pure and tested for each row of DESIGN.md §11.4; **who may publish is decided by the role's
  statement before a token is looked for** (`withRepository` reads the role, the project and the two candidate tokens in one statement). A shared token
  is the owner's, and a member's own wins; a refused or ended one counts as none. A contributor cannot publish with a shared token (`publish/service.test.ts`).
- **Compared in constant time / never trusted from a request.** Invitation links are hashed and compared by their hash; sign-in is the package's.
- **Every outbound call has a timeout** (`provider/github/client.ts`, 15 s by default), and a server render waits on GitHub only through it.
- **Found:** nothing in the code. _For the owner_ (F4, F9): see below.

### 2. The commit

- **Only the change set's paths are written** (`AGENTS.md`). `buildPlan` is pure, and `service.test.ts` checks the tree of every commit against its
  change set: a post with two images is exactly three files; a rename removes the old path and adds the new; a deletion removes the file and only the
  media the person chose and the site has; the tree is otherwise the head's, unchanged.
- **Nothing under `.git` or `.github`, whatever asks** (`isWritablePath`): held in `writeCommit` itself, so that no caller can skip it. A
  deletion's chosen media is checked to be a library file the site has (`changes.test.ts`).
- **Never over a changed file.** Every draft carries the blob it began from; a file that changed, went, or whose new path is taken is a conflict, and
  nothing is written for a publish with any (`conflicts` and `problems` are said all at once). A branch that moved is planned again once, which is a
  conflict where the new commits touched a draft's file (`service.test.ts`, both cases).
- **All or nothing.** A failure injected at the blob, the tree, the commit and the branch's move leaves the branch's tree and every draft as it was, and
  no `publish` row. The branch is moved last, **without force**.
- **Who it says made it** (`authorshipOf`): the publisher, or the one contributor who wrote every draft; other writers as `Co-authored-by`. The
  committer is the token's account. A member's commit identity defaults to an address of Plainwrite's that reaches nobody; the sign-in address is
  used only if they put it there.
- **Found:** F2 (uploads and publishes were not rate limited) and F1 (below), both fixed.

### 3. Parsing a repository's files

- **Nothing of a connected repository is executed.** `src/astro/parse.ts` reads `content.config.ts` with Babel's parser, which only parses; it has
  limits (256 KB, depth 40, a bound on steps) and reports what it could not see rather than guessing. `parse.test.ts` plants a config whose evaluation would
  write a file and set a global, and neither happens. Frontmatter is YAML parsed by a library that keeps the document and refuses TOML, a mapping that is
  not one, and a file over 5 MB; a body is bytes, never parsed except by the editor's own check in the browser.
- **MDX is never parsed** beyond its frontmatter: it is text in a source editor.
- **A file is written back byte for byte except where edited**, over a corpus of 89 real entries (`corpus.test.ts`, with its licences recorded).
- **The editors run nothing of a text:** raw HTML in a Markdown body is shown as text, links are not followed, and an image is drawn only from an address
  the page gives for a library file (`imageSource`: the project's own route). The browser test of the rich view checks that the page's policy refuses
  nothing.
- **Found:** nothing.

### 4. Media

- **A kind is judged by its bytes** (`src/media/kinds.ts`): PNG, JPEG, GIF, WebP and AVIF. **SVG is refused**, since it can carry script. A name is made
  safe and given the extension its bytes have, so a script's name never reaches the repository (`names.test.ts`).
- **Serving** (`/projects/[projectId]/media/[sha]`): only a blob the library lists, only as the image its bytes are; `Cache-Control: private, immutable`
  (no shared cache keeps a private repository's image), `nosniff` (the header every response has), and a policy of its own that runs nothing. A README's
  blob, a file outside the folder and a file named like an image that is not one are not found (`media/service.test.ts`, with the guard removed to see it fail).
- **Uploads** are one commit of one file on the media branch, `[skip ci]`, by an editor or owner; size and kind are checked before GitHub is asked.
- **Found:** F2 (rate), fixed. A host that builds every branch (Vercel) builds on each upload: said on the media page and in the guide, not fixable here.

### 5. Access

- **Every page, route and action is listed** in `src/access/routes.ts` with who may use it, held to the files by `routes.test.ts`. `access.test.ts` calls
  each entry that belongs to a project as a stranger and as each role short of it, and expects not found, **and that nothing changed here or on
  GitHub**; it also compares the project's drafts and notices before and after. Phase 1 added the pages, routes and actions of the entry's screens, publishing, the library, the history and the bell to it, each with a call.
- **The permission is in the statement:** drafts, notices, history and the library are reached through `memberMay`/`roleMay` in the same statement
  (`drafts/store.ts`, `notices/store.ts`, `publish/status.ts`). A refusal reads as not found.
- **A route that changes something checks `Origin`** (server actions by Next itself); the new GET routes only read, and answer `404` to a stranger.
- **Actions take plain, bounded arguments** (`publish-actions.ts` checks the shape of a request and caps the ids; `draft-actions.ts` the version, the
  fields as a plain object and the body's type). A client's choice in a conflict is held to the same limits as a save (F1).
- **Each page draws its own frame,** so a role changed by a hand-over is not shown a stale sidebar (found by a browser test).
- **Found:** F1 and F2, fixed.

### 6. Invitations, sign-in through core and deletion

- **Invitations** (unchanged since leg 3): a random token whose hash only is stored, 14 days, one acceptance, revocable, at most 20 waiting; whoever holds
  the link can accept it once signed in. Browser tests walk them.
- **Sign-in through core** is the package's `sovereignSignIn`: PKCE, the callback matched by `sub`, the refresh token sealed in the SDK's store with the
  key ring. `auth/sovereign.test.ts` drives it over real requests against the SDK's fake core: a forged callback signs no one in, core's failure comes back
  to `/sign-in?error=…` and no further, and `returnTo` never leaves the site. One way in, never both (an instance that sets both starts in suite mode).
- **Core's notices** are guarded (a form over 16 KB refused unread, 300 a minute) and tested end to end: a replay is refused even by a new process, and a
  notice wrong in any way ends and deletes nothing (`sovereign/notices.test.ts`).
- **Deletion** is one routine, safe to run twice; the test seeds a row of every table, including the new `publish` and `notice`, and finds nothing
  personal left; a draft stays with its project and a publish keeps the name only.
- **Found:** nothing.

### 7. What phase 1 added since the design

- **Notices** hold no one's words, no entry's content and no token (`notices/words.ts`); core's calls are made one by one so that a refusal changes nothing
  else. Someone who left is told nothing.
- **Unsaved text** is kept in the browser's `localStorage` until a save succeeds, inside `try` and never relied on, written with who it was kept for and offered back to them alone (F3, F13).
- **The seed** makes accounts with a password written in its source: `seedRefusal` refuses `NODE_ENV=production` and a database that is not on this
  machine, and every way into the seed asks it, not only `pnpm seed`; it is not in the image's code path.

## Findings

| #                                                                                                                                                        | Area            | Finding                                                                                                                                                                                                                                                                                              | Severity | Status                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1                                                                                                                                                       | Access, drafts  | Settling a conflict wrote text into a draft **without the limits a save has** (body 1 MB, fields 256 KB): an editor could store far more.                                                                                                                                                            | Medium   | **Fixed**: `resolveConflict` holds the resolution to the same limits (`conflicts.ts`, with a test), and the limits are now an argument it must be given, so no caller can settle without them. |
| F2                                                                                                                                                       | Tokens, media   | An upload and a publish are writes to GitHub with the project's token, which may be the owner's and shared, and nothing limited how often: one careless or ill-meant editor could use up its rate limit for everyone.                                                                                | Low      | **Fixed**: 60 uploads and 30 publishes per person in ten minutes, counted in the database (`limits/acts.ts`).                                                                                  |
| F3                                                                                                                                                       | Privacy         | Unsaved text stayed in the browser's storage after the person signed out, for the next person at that browser.                                                                                                                                                                                       | Low      | **Fixed**: signing out forgets every kept text (`forgetKept`, with a test). A tab closed without signing out keeps its text: that is the recovery it is for.                                   |
| F4                                                                                                                                                       | Supply chain    | The body editor needs 14 packages the design system lists as optional peers (`mdast-util-*`, `micromark-extension-gfm`, ProseMirror's libraries). They were added as dependencies without asking, since the editor does not run without them.                                                        | Low      | **Accepted** by the owner, 2026-12-02.                                                                                                                                                         |
| F5                                                                                                                                                       | Privacy         | When hosted, Plainwrite sends a notice's words, which name the project, to core's bell and mail: the instance's operator can read project names.                                                                                                                                                     | Info     | **Accepted** by the owner, 2026-12-02.                                                                                                                                                         |
| F6                                                                                                                                                       | Data            | A library file of 1 MB or less is kept in the database's `repo_cache` (as the other reads of the repository are), so a private repository's images are in the database too.                                                                                                                          | Info     | **Accepted** by the owner, 2026-12-02.                                                                                                                                                         |
| F7                                                                                                                                                       | Operations      | `PLAINWRITE_GITHUB_API_URL` may be `http` on localhost, where every call carries a token. Only for a developer's own machine.                                                                                                                                                                        | Info     | **Accepted** by the owner, 2026-12-02.                                                                                                                                                         |
| F8                                                                                                                                                       | Operations      | Whether core needs the app scopes `notifications:send`, `email:send` and `activity:write` given by its operator before hosted notices arrive (core-app §3.7.1) was not tried against a live core.                                                                                                    | Info     | **Open**, not a defect: closed at 10.5, on a live instance (see below).                                                                                                                        |
| F9                                                                                                                                                       | Process         | Two things in this review were not tried: a real instance (10.5), and the browsers' keyboard and light/dark behaviour (the owner's walk).                                                                                                                                                            | Info     | **Open**, not a defect: closed by the owner's walk and by 10.5 (see below).                                                                                                                    |
| F10                                                                                                                                                      | Access, publish | A publish may be **told to remove any file of the library the site has** (`removeMedia`), not only the media the drafts it publishes refer to: an editor can take a library image off the site's branch when nothing in the publish uses it.                                                         | Medium   | **Open, the owner's**: either narrowed to what the drafts name, or said in §10.1 and §9 as an editor's, since the library is theirs to add to.                                                 |
| F11                                                                                                                                                      | Tokens          | **The preview of a publish** was not counted against the project's token though it reads the branch and every collection the drafts refer to, and one ask could name 1 000 drafts.                                                                                                                   | Low      | **Fixed**: previews are counted with uploads and publishes (`limits/acts.ts`), and a publish or a preview names 100 drafts at most.                                                            |
| F12                                                                                                                                                      | Notices         | A notice was claimed for delivery in a batch, and where handing one on failed the rest of the batch stayed claimed and was never sent.                                                                                                                                                               | Low      | **Fixed**: each notice is handed on by itself, so one that cannot be is nothing else's failure (`notices/deliver.ts`).                                                                         |
| F13                                                                                                                                                      | Privacy         | Kept text was cleared at sign-out from the frame's one menu item: a session that ended another way (expired, core's logout, an account deleted) left the next person at that browser the previous one's unsaved text.                                                                                | Low      | **Fixed**: kept text is written with who it was kept for and offered back to them alone (`autosave.ts`, with a test); signing out still forgets all of it.                                     |
| F14                                                                                                                                                      | Operations      | The sweeping of spent rate buckets was counted per limiter, and a limiter is made per request, so the count never reached the sweep.                                                                                                                                                                 | Info     | **Fixed**: counted in the process (`limits/rate.ts`).                                                                                                                                          |
| F15                                                                                                                                                      | Robustness      | Three small trusts: a notice that could not be raised turned a build read into a 500; a stored commit email was believed where it is used (into `Co-authored-by` lines) as far as it was checked where it was saved; the seed's not-here checks stood in `pnpm seed` rather than in the seed itself. | Info     | **Fixed**: the notice is raised without failing the read; the address is checked where it is used; `seedRefusal` belongs to the seed and every way into it asks it.                            |
| **Not found:** a way for a stranger or a lower role to read or change a project's drafts, library, history or notices; a way to write outside the change |
| set; a token in any response, row or log; an evaluation of the repository's code; a stored or reflected script in the editors or the media route.        |

## The owner's decisions

**2026-12-02, the owner, in conversation:** the review is accepted, which passes the gate of leg 9. In particular:

- **F4, F5, F6 and F7 are accepted as they stand,** as the review recommended: the editor's 14 peer packages stay; core's notices may carry project names;
  library images of 1 MB or less may be kept in the cache; `http` stays allowed on localhost.
- **F1, F2 and F3 were fixed** in the change that wrote this review (`fix(security)`), each with a test.
- **F8 and F9 are not defects and are not closed.** They stay open, and what closes each is below. Neither waits for the other, and neither blocks the
  release's promotion (10.4): F8 can only be tried once Plainwrite is hosted, which is after it, and F9's walk is the gate of leg 7, which is the owner's.

### What closes F8 and F9

- **F8, the app scopes** (at 10.5, on the live instance): the operator grants Plainwrite `notifications:send`, `email:send` and `activity:write` when adding
  it (core-app §3.7.1); then one person of the instance takes a notice (marking a draft ready is the quickest) and finds it in core's bell and, for a
  kind worth a mail, in their email. If core refuses, the notice is still in Plainwrite's own bell and nothing else changes, as the delivery tests hold; the
  fix would be the operator's grant, or a change to what the manifest asks for. Write the result here.
- **F9, a real instance** (also at 10.5): a person of the instance signs in through core, connects a site, and publishes a post that the host builds.
- **F9, keyboard and light/dark** (the owner's walk, before the release): walk journeys 1 to 5 once with the keyboard alone, and once in light and once in
  dark. Look for a control that cannot be reached or seen, a focus that is lost on a dialog (publish, conflict, discard), and a colour that is unreadable.
  Write what is found here, as findings of their own.

## Follow-up: the same code read again (2026-12-02)

The phase 1 code, read once more after the owner accepted this review, produced F10 to F15. F11 to F15 are fixed in the change that adds
this section, each held by a test where a test can hold it and by the publish journeys of `pnpm run e2e` where the fix is in a server action; **F10 is the owner's**, since it is a question of what an editor is allowed to do rather
than of a mistake: the change set of a publish is what the person presses Publish chooses, and the code checks that a chosen path is a library file the
site has, but not that the drafts being published use it. Narrowing it is a few lines in `publish/changes.ts`; widening the sentence in §10.1 is a
sentence. Until the owner says otherwise the code stands as it is and the review says plainly what it lets an editor do.
