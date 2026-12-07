# Epic 4: GitHub

## Status

⏳ In progress.

## Overview

Everything that talks to GitHub, behind one provider interface so that GitLab and Forgejo (phase 2) change nothing above it. Tokens are personal
access tokens; the owner's can be shared with the project's members.

## Related

[`DESIGN.md`](../../DESIGN.md) §5, §10.1, §10.3, §11 · the spike's findings (5.1)

## Tasks

#### ✅ 4.1 — The provider and its reads

**Goal:** read a repository through one interface, cached by commit. **Design:** §5, §7.1, §11.1. **Depends on:** 1.9, 5.1.

**Technical:** `src/provider/types.ts` (head of a branch, tree, file, commit with author and committer, statuses, checks, deployments) and
`src/provider/github/`: REST with `ETag`s, rate-limit headers read and respected, a truncated tree re-read per collection folder, GitHub's errors
mapped to a few kinds (no access, not found, protected, rate limited, unavailable). `repo_cache` keyed by SHA, and a job pruning it.

**Accepts when:** a second read at an unchanged head makes one call (the ref), a truncated tree is read whole for the folders asked, and each error
kind is shown by a test against the fake.

**Done as:** `src/provider/types.ts`, the interface, and `src/provider/github/` for it: `client.ts`, the only holder of a token, with ETags kept
per token's hash, the rate limit (nothing asked once spent; a moment's wait under 100 left), a timeout, Next's fetch cache off, and the five
kinds of `errors.ts`, which carry GitHub's sentence and never the token or the request. Owner, repository, branch, SHA and folder are checked
before they reach an address (`names.ts`). A tree lists regular files only, never a link or a submodule; one too large is read folder by
folder, its root's files always among them, whatever folders are asked for. A report a token may not read is `null`. `repo_cache`
(migration `0004_add_repo_cache`) and `cachedReads` keep trees and files up to 1 MB by project and SHA, and a daily job prunes what has not
been read for 30 days. `PLAINWRITE_GITHUB_API_URL` points elsewhere, for GitHub Enterprise Server and the tests' fake, which now has
links, submodules, an empty repository's 409 and the User-Agent it requires.
**Left out:** writing (4.4); caching parsed configs (5.2, 5.3); nothing here has met real GitHub, whose answers the fake follows from its
documentation and the spike.

#### ✅ 4.2 — Tokens: storing, checking, expiry

**Goal:** a member's token for a project, checked, encrypted, never shown back. **Design:** §11.2. **Depends on:** 4.1, 3.2.

**Technical:** `github_token`; the check on save (account, kind, reach, write access) as the spike settles; `src/crypto/`'s key ring with
`PLAINWRITE_ENCRYPTION_KEY`; what the screen may show (login, kind, last four, last used, expiry); a job warning 7 days and 1 day before expiry and
marking a token GitHub refuses. The owner's first token connects the project to `owner/name` and branch.

**Accepts when:** a token without write access is refused with the reason, a stored token is found in no row in plain text, base64 or hex, it never
reaches a browser response or a log (a test greps both), and the expiry notices fire once each.

**Done as:** `github_token` and `notice`, and the repository's columns on `project` (migration `0005_add_tokens`). `src/crypto/keys.ts` and
`envelope.ts`, from Shopper's under Plainwrite's own names; `PLAINWRITE_ENCRYPTION_KEY` is required at start-up and the manifest has the
instance generate it. `src/tokens/`: the check on saving (`check.ts`), in the order role, rate limit, GitHub, seal, store (`service.ts`); the
one place a stored token is opened (`secret.ts`, held by a test); and `watch.ts`, a job that raises a notice a week and a day before a token
ends and for one marked refused, each claimed once, and moves tokens to a new key. The owner connects, replaces and removes theirs in a
project's settings, an editor on the project's token page; since 0.2.0 the owner's first token is given as the project is made (3.1), on the
repository's default branch, by the same check. Naming another repository drops every member's token. A browser test sends two
tokens and a wrong one, and searches every answer and the server's log for them. **Left out:** marking a token refused and refreshing its
end where it is used (4.3, which first uses one); delivering notices in the bell and by mail (8.1, 9.1); changing nothing but the branch
without a token.

#### ✅ 4.3 — Sharing, and choosing a token

**Goal:** the owner declares the project shared or not, and each GitHub call uses the right token. **Design:** §11.3, §11.4. **Depends on:** 4.2.

**Technical:** `project.token_shared`; `src/tokens/choose.ts`, pure, taking the operation (read or publish), the project and the member, after
`src/access/` has allowed it, returning a token id or "needs a token"; reads always with the owner's token, and a member's own token winning in a
shared project (`DESIGN.md` §11.3, §11.4); turning sharing off tells members without a token (9.1 when hosted).

**Accepts when:** every row of §11.4's table is a test, a contributor is refused publish before any token is chosen, and turning sharing off makes
the next publish of a member without a token ask for one.

**Done as:** `project.token_shared` (migration `0006_add_token_sharing`), set by the owner in the settings (`src/tokens/sharing.ts`), off until chosen
and off again when the repository changes. Since 2026-12-07 it is chosen as the project is made, in the new project's dialog, ticked
(`createConnected`), so that an editor the owner invites publishes at once. `chooseToken` (`choose.ts`) is §11.4's table, pure; a token refused or
ended counts as none, so a member whose own has stopped working publishes with a shared one. `withRepository` (`use.ts`) is the one way to a project's
repository: one statement reads the role, the repository and the tokens, so that no token reaches a repository other than the one the project then
had; one is chosen, opened for the work, its use and reported end kept, and one GitHub answers 401 to marked refused. Turning sharing off raises
`sharing-off` for each member who may publish and has no working token. **Left out:** recording whose token a publish used (7.4's `publish` row);
delivering the notice (8.1, 9.1).

#### ✅ 4.4 — One commit of many files

**Goal:** write a set of changes as one commit with a chosen author and committer, or nothing. **Design:** §10.1, §11.5. **Depends on:** 4.1, 4.3.

**Technical:** the Git Data API: blobs, a tree on the head's tree with removals, a commit with the head as parent, author and committer set explicitly
(committer `plainwrite_bot` since 2026-12-07; before, the token's GitHub no-reply address), the ref moved without forcing; for the media library, a
branch begun with a commit that has no parent (`DESIGN.md` §9); a refused move reported as "branch moved" for 7.4 to retry; branch protection reported
in words.

**Accepts when:** against the fake, a commit holds exactly its change set, names both people, a racing update is reported and leaves the branch as
it was, and a protected branch's refusal reaches the caller as "protected"; the same is shown once against a real sandbox repository with a test
token (`PLAINWRITE_TEST_GITHUB_*`, skipped without it).

**So far:** `writeCommit` (`src/publish/commit.ts`): blobs, a tree on the head's, a commit that follows it with the author and committer both set, and
the branch moved without force; with no head it begins a branch of its own, for the media library. A moved branch is the provider's new `moved`, a
protected one `protected` with GitHub's sentence, and either leaves the branch as it was. Paths are checked, and nothing is written under `.git` or
`.github` (`paths.ts`). The committer is `plainwrite_bot` at the instance's no-reply address (`committerOf`), since 2026-12-07; it was the token's
account under its GitHub no-reply address, as the live run below shows. **Done:** the live test (`src/publish/live.test.ts`) ran on 2026-12-01 against
the sandbox repository `sovereignfs/fjord-sample-ssg-astro` with a fine-grained test token (`PLAINWRITE_TEST_GITHUB_*`) and passed: two commits of
several files landed on a `plainwrite-test/` branch of its own, each naming the member as author and the token's account as committer, `main`
untouched, and a stale head refused as "branch moved" (research 0001 §4). The owner deferred the sandbox on 2026-11-28 and passed leg 4's gate on
2026-11-29 with the run open, to be made before leg 6; it is made, and leg 6 may begin.

#### ✅ 4.5 — Build status

**Goal:** building, live or failed for a commit, and the site's address. **Design:** §10.3. **Depends on:** 4.1.

**Technical:** statuses, check runs (where the token may read them) and deployments with their newest status, reduced to one state by a pure
function; any failure is failed, anything unfinished is building, nothing is "no build reported"; an address shown only if it is `http(s)`; read on
view, and after a publish every few seconds for a few minutes.

**Accepts when:** the reduction is tested on recorded answers of Cloudflare, Netlify, Vercel and GitHub Pages (from the spike), and a token that
cannot read checks still shows building and live from statuses and deployments.

**Done:** `src/provider/build-status.ts` is the pure reduction. `src/publish/status.ts` (`readBuild`) reads a commit's, or the head's, statuses,
check runs and deployments with the owner's token, gives the host's address or `site.url` (only ever http or https), says in words where
nothing is reported and only a fine-grained token read (that host's build needs a classic token) with the commit linked on GitHub, and keeps
what it read on the publish of that commit, held to a member of the project; `listPublishes` is the history. The route
`/projects/[projectId]/build/[sha]` answers it as JSON, never cached, for members; `poll.ts` reads at once and then every few seconds for
five minutes, stopping at live or failed and while the page is hidden, and `use-build.ts` is its hook.
