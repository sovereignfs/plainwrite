# Epic 10: Release 0.1.0

## Status

⏳ In progress: 10.1, 10.2 and 10.3 are done; 10.4 and 10.5 need a push, a promotion and an instance.

## Overview

From a working app to a published image hosted on an instance.

## Related

[`DESIGN.md`](../../DESIGN.md) §2 · `sovereign`'s `docs/releasing.md`

## Tasks

#### ✅ 10.1 — Development seed and a demo site

**Goal:** `pnpm seed` gives a working Plainwrite on the fake GitHub, and a demo Astro site to try it with. **Design:** §3. **Depends on:** 7.4, 5.4.

**Technical:** accounts in each role, a shared and an unshared project, drafts (one ready, one in conflict), publishes with each build state; the
demo site is the official blog template with a committed `plainwrite.json`, in the fake and as a fixture.

**Accepts when:** every journey of §3 can be walked on the seed without a network.

**Done:** `pnpm seed` (`scripts/seed.ts`, run through `jiti`) starts the fake GitHub, makes the seed through the app's own paths (`src/seed/seed.ts`:
accounts through better-auth with the password derived as the sign-in page derives it, so they sign in by hand; projects, invitations, a token and
sharing; drafts and publishes by the services the screens call) and keeps the fake running until Ctrl-C. Asha owns a shared project with Ben, its editor,
and Chen, its contributor, and has a draft marked ready, one in conflict, one that deletes a post, and publishes whose builds are live, building, failed
and not reported; Dana owns one that is not shared, where Ben is asked for a token. It is idempotent, refuses production and a database that is not on
this machine, and `--remove` takes only its own away; `seed.test.ts` runs it on an empty database. The demo site is the sample site with its
`plainwrite.json` (`src/testing/github/demo-site.ts`), also the browser tests' template. The journeys of §3 are `e2e/journeys.spec.ts` and `e2e/site.spec.ts`.

#### ✅ 10.2 — Documents

**Goal:** what an operator and a site owner need. **Design:** §11.2, §13. **Depends on:** 1.8, 5.2.

**Technical:** the README (running alone and hosted, every setting); a site owner's guide: making a fine-grained token, what sharing it means,
`plainwrite.json` field by field, branch protection.

**Accepts when:** someone new follows the guide from an Astro site to a published post, and every setting in `.env.example` is in the README.

**Done:** the README (what it does, running it alone and hosted, the seed, every setting in a table that `docs.test.ts` holds to `.env.example`) and
`docs/guide.md`, the site owner's guide: making a fine-grained token and what each permission is for, connecting, `plainwrite.json` field by field, writing,
publishing and conflicts, branch protection, bringing others and what sharing means, and what is kept of a person. Nobody new has followed it yet.

#### ✅ 10.3 — Security review of phase 1

**Goal:** a written review before the release. **Design:** §5.3. **Depends on:** 7.5, 8.5, 9.2, 2.3.

**Technical:** at its centre: tokens (storage, use, never leaving the server, sharing as access not role), the commit (only the change set's paths),
parsing a repository's files (no evaluation, parser limits on size and depth), media (kinds, names, serving), access (§5.2), invitations, sign-in
through core, deletion.

**Accepts when:** `docs/security/review-phase-1.md` is written, and every finding is fixed or accepted by the owner in it.

**Done:** the review is `docs/security/review-phase-1.md`. It found three things and fixed them (a resolution of a conflict bypassed a draft's size limits;
uploads and publishes were not rate limited; unsaved text stayed in the browser after sign-out), and four decisions were put to the owner, who **accepted
them on 2026-12-02** (the editor's peer packages, project names in core's notices, images in the cache, `http` on localhost). That passes the gate of leg 9.
Two checks are not defects and stay open, with what closes each written in the review: the app scopes on a live instance (F8, at 10.5), and a real instance
and the owner's keyboard and light/dark walk (F9).

The phase 1 code was read again the same day, which found six more (F10 to F15): a preview of a publish that cost the project's token uncounted, a batch of
notices that could be left claimed and unsent, kept text that outlived a session that ended without signing out, a rate-bucket sweep that never ran, and
three small trusts. All are fixed. **F10 stays open and is the owner's**: a publish may be told to remove any library image the site has, not only what its
drafts use, which is either narrowed in `publish/changes.ts` or written into the design as an editor's.

#### 📋 10.4 — Release 0.1.0

**Goal:** the image published. **Depends on:** 10.3, 10.2.

**Technical:** the suite's release promotion, amd64 and arm64 to `ghcr.io`, the changelog.

**Accepts when:** `ghcr.io/sovereignfs/plainwrite:0.1.0` runs each Compose setup.

**Prepared, not done:** `version` is 0.1.0 in `package.json` and `CHANGELOG.md` has the release's notes under `[Unreleased]`, to become `## [0.1.0] - <date>` when
it is promoted. The rest is the promotion pull request from `develop` into `main` titled `Release v0.1.0`, merged with a merge commit, which tags and
publishes the image (`RELEASING.md`): it needs a push, and nothing has been pushed.

#### 📋 10.5 — Hosting on an instance

**Goal:** Plainwrite on the live instance. **Depends on:** 10.4.

**Technical:** `sv app add plainwrite`; the app scopes granted; a real site connected.

**Accepts when:** a person of the instance signs in through core, connects a site, and publishes a post that the host builds.
