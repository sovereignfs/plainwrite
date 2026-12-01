# Epic 1: Foundation

## Status

✅ Done (2026-11-28).

## Overview

The repository that can hold Plainwrite as `DESIGN.md` designs it: a Next.js app that runs alone or hosted, on three forms of database. Nothing a
person would notice. **The app template is the start** (`npm create @sovereignfs app`), and **Shopper is the model** for what the template does not
yet give (three database forms, the job runner, `@sovereignfs/auth`); each task says what it took from where.

The drafts written in planning (`DESIGN.md`, `ROADMAP.md`, `docs/`) are already in `sovereignfs/plainwrite`. **The template refuses a folder that
is not empty**, so 1.1 makes the app in a fresh folder and brings it into the repository, beside the drafts.

## Related

[`DESIGN.md`](../../DESIGN.md) §5, §13.4, §18 · `docs/building-an-app.md` in `sovereign` · Shopper's `docs/epics/foundation.md`

## Tasks

#### ✅ 1.1 — The repository, from the template

**Goal:** `sovereignfs/plainwrite` holding the app the template makes, beside the planning drafts. **Design:** §5, §13.4. **Depends on:** nothing.

**Technical:** `npm create @sovereignfs app plainwrite --port 3012` in an empty folder; bring what it makes into the repository, keeping `DESIGN.md`,
`ROADMAP.md` and `docs/`; write Plainwrite's own sections of `AGENTS.md` around the template's shared block: what Plainwrite is, the source of truth,
and "Rules of an app" from `DESIGN.md` §5.3. Settle with the template's current manifest fields whether draft media on `/data` need declaring (§13.4).
The owner made the GitHub repository on 2026-11-28; the workbench's manifest gains `plainwrite`.

**Accepts when:** the repository holds both the drafts and the template's app, the template's sync check reports no drift, and the manifest says
port 3008 (it was 3012 when the app was made; the owner changed it on 2026-12-02).

**Done as** (2026-11-28): the app made by `@sovereignfs/create` 0.28.1 (`app plainwrite --port 3012`) in an empty folder, its files copied in
beside the drafts on `develop`. Changed from the template: the description in the manifest and `package.json`, the `directory` scope, the
app's sections of `AGENTS.md`, the README's opening, and two build files ignored (`next-env.d.ts`, `tsconfig.tsbuildinfo`) with the changes
Next.js makes to `tsconfig.json`. The manifest declares no `data` path (`DESIGN.md` §13.4). The shared files are as `sync`
writes them. The workbench's manifest was left alone (the owner said not now). Verified: a frozen install, `pnpm run verify`, `pnpm run build`,
`create app sync --check`. Not verified: the app started, or its image built.

**Left for later tasks,** found on the way:

- The template now has the three database forms and `@sovereignfs/auth`, which this epic was written to take from Shopper (settled since, `DESIGN.md` §22).
- The template's notes page, file routes and Web Push are still there (removed since, §22).
- The environment contract has new apps read `FIELD_ENCRYPTION_KEYS` (`env.md` §3); the design names `PLAINWRITE_ENCRYPTION_KEY`
  (settled since, `DESIGN.md` §22).
- The template keeps its code in `lib/`; §5.1 puts it in `src/`.
- No `LICENSE` file or `license` field (the suite is AGPL-3.0-or-later), and the template's changelog entry is dated 2026-01-01: for 1.2.
- The owner asked for a media library that commits at upload; settled the same day as a branch of its own (`DESIGN.md` §9, §22).

#### ✅ 1.2 — Format, lint, test tooling and CI

**Goal:** the checks every later task runs. **Design:** `building-an-app` in `sovereign`. **Depends on:** 1.1.

**Technical:** what the template brings (Prettier, ESLint, TypeScript strict, Vitest, the shared CI workflows), checked; one real test.

**Accepts when:** each check passes, and each is seen to fail on a planted fault.

**Done as** (2026-11-28): Shopper's `prettier.config.ts`, `eslint.config.ts`, `vitest.config.ts`, `types/eslint-plugin-jsx-a11y.d.ts`,
`.editorconfig`, `.node-version`, `.prettierignore` and their dev dependencies; `typecheck` runs `next typegen` first. `verify`, which the
pre-push hook runs, and CI's first job of checks (`Check` then) run formatting, linting, types, tests and the manifest check; CI also ran on
each push of `main` until work moved to `develop` on 2026-11-29. The first test holds the port to 3012 in the manifest, the scripts, `.env.example` and `compose.yml`. The
licence (`LICENSE`, AGPL-3.0-or-later) and `license`; the changelog's template entry became `[Unreleased]`. Verified: formatting, linting,
types, the tests and the manifest check each failed on a planted fault and passed without it; the build and the shared-file check pass.

#### ✅ 1.3 — Configuration and start-up

**Goal:** Plainwrite's settings, declared once. **Design:** §15. **Depends on:** 1.2.

**Technical:** `@sovereignfs/config` with prefix `PLAINWRITE`; the shared names of `contracts/env.md`; Plainwrite's own (`PLAINWRITE_WORKER`,
`PLAINWRITE_ENCRYPTION_KEY[_PREVIOUS]`, the limits of §17), names settled here; `.env.example`. The server refuses to start on a
wrong setting; no secret has a default.

**Accepts when:** a missing or malformed setting stops start-up with a message naming it, and every setting is in `.env.example`.

**Done as** (2026-11-28): `src/config/` in Shopper's shape (`env.ts` the one place the environment is read, `loadConfig` that never throws,
`edge.ts` for the proxy), with the database's settings from Shopper's `src/db/config.ts`, plus the direct address, and mail's from its
`src/mail/config.ts`; the limits of `DESIGN.md` §17 as `PLAINWRITE_LIMIT_*`. Sign-in is checked by `@sovereignfs/auth`'s own rules, with one
way in: a core turns Plainwrite's accounts off, and the settings that then do nothing are named once. `instrumentation-node.ts` stops the
server on a wrong setting. `.env.example` gives every setting, held by a test. The template's `lib/config.ts` is gone. **Left out:** the
encryption key, whose setting was open then (settled since, `DESIGN.md` §22); the sign-in's database setting is still read by `@sovereignfs/auth` itself until 1.4.
Verified: the standalone server exits 1 on one missing and one malformed setting, naming both and printing neither value; a test of the
environment rule and one of silent values were seen to fail with their safeguards off.

#### ✅ 1.4 — The database layer

**Goal:** sqld, a SQLite file and PostgreSQL, for Plainwrite's store and the auth store. **Design:** §18.1. **Depends on:** 1.3.

**Technical:** Shopper's `src/db/`, renamed to `PLAINWRITE_`: clients, a schema and generated migrations per dialect and store, applied at start-up
under a lock, a parity test; tests read `PLAINWRITE_TEST_*`.

**Accepts when:** an empty database of each form migrates and answers, and the parity test fails on a column added to one dialect only.

**Done as** (2026-11-28): Shopper's `src/db/` renamed (clients, sqld namespaces, provisioning, retry, query helpers, migrations under a lock,
the parity test and the test support), its `drizzle.*.config.ts`, `scripts/db-generate.mjs`, `scripts/boot-check.mjs` and
`scripts/serve-standalone.mjs`; the sign-in's store and the SDK's stores from Shopper's `src/auth/`, its tables migrated by the packages.
The template's `lib/db.ts`, `lib/migrate.ts`, `lib/stores.ts` and hand-written SQL are gone; the first migration holds `rate_bucket`.
Changed from Shopper: on PostgreSQL both stores share one pool, so that the app keeps within `PLAINWRITE_POSTGRES_POOL_MAX`; the manifest
asks for session connections (`DESIGN.md` §13.4, §18.1). CI runs the data layer and a fresh start on each form. Verified: the tests on a
file, sqld 0.24.33 and PostgreSQL 18; the built server starting on each, on PostgreSQL with a role limited to two connections; the parity
test failing on a column added to one dialect only. **Left out:** CI itself, until the first push.

#### ✅ 1.5 — Headers, CSP and the access list

**Goal:** the security frame every route sits in. **Design:** §5.2, §5.3. **Depends on:** 1.3.

**Technical:** a per-request nonce CSP (`default-src 'self'`, `connect-src 'self'`, `frame-src 'none'`, no `'unsafe-inline'`; `img-src 'self'
blob:` since images are served by Plainwrite, §9), HSTS over https, `nosniff`, `Referrer-Policy: same-origin`, `Origin` checked on changes;
`src/access/routes.ts` started, with its test that fails when a route is not listed.

**Accepts when:** headers are read on a page, an API answer and an error, and an unlisted route fails the access test.

**Done as** (2026-11-28): Shopper's `src/security/csp.ts` and `src/access/origin.ts` with their headers, `proxy.ts` on every request but the
built files, and `next.config.ts` for the headers of every response; `src/access/routes.ts` lists every page, route and server action, and
its test fails on one that is not listed or on an action declared outside a file of its own. Changed from the plan and from Shopper:
`Referrer-Policy: same-origin`, since under `no-referrer` a browser sends `Origin: null` with a form's `POST`, which every origin check
refuses; style attributes are allowed (the design system positions with them), style elements and scripts need the nonce, and WebAssembly is
allowed for the sign-in value; images come from Plainwrite alone. The template's `lib/csp.ts` is gone. Verified: on the built server, the
headers on a page, an API answer and a 404, and every script tag carrying the request's nonce; the access test failing on an unlisted route
and the policy test failing on `'unsafe-inline'`.

#### ✅ 1.6 — The job runner

**Goal:** jobs in the web process that claim their work. **Design:** §5. **Depends on:** 1.4.

**Technical:** Shopper's `src/jobs/`, renamed; `PLAINWRITE_WORKER=off` for all but one process.

**Accepts when:** a job run from two processes at once does its work once.

**Done as** (2026-11-28): Shopper's `src/jobs/` (runner, claim and their tests) renamed, started by `instrumentation-node.ts` unless
`PLAINWRITE_WORKER=off`, and stopped on `SIGTERM`. No job exists yet; each later task adds its own to `src/jobs/index.ts`. Verified: the
claim won by exactly one of several connections racing, as separate processes would, on a file, sqld and PostgreSQL, and failing when every
claimer is told it won; the built server stopping on `SIGTERM`.

#### ✅ 1.7 — Browser tests

**Goal:** Playwright in Chromium and WebKit, at desktop and phone widths, against a built Plainwrite. **Design:** §14. **Depends on:** 1.4, 1.9.

**Technical:** Shopper's setup, with the fake GitHub (1.9) started beside the app so that browser tests connect, edit and publish without the
network.

**Accepts when:** one test signs up and sees the empty home on both browsers and both widths.

**Done as** (2026-11-28): Shopper's Playwright setup: the built app started by `scripts/serve-standalone.mjs` on a SQLite file of its own (or
the database the environment names), every setting blanked so that a developer's `.env` cannot reach it, and the fake GitHub beside it
(`e2e/fake-github-server.ts`); Chromium and WebKit at a desktop's and a phone's width; CI runs them. Tests: a person signs up, sees the empty
home and signs out with no refusal by the policy, no console error and nothing from another site; the password as typed is never sent; the
security headers on a page, an API answer and a 404; an inline handler refused. Each test has its own address, as a proxy would report it, so
that the sign-in's rate limits do not meet one another. Changed in the template's pages on the way: the sign-in pages no longer nest the
card's `main` in another, the home page says who is signed in in the page (a phone hides the header's description), and the page styles no
longer reach into the design system's forms. Verified: 20 tests, on both browsers and widths.

#### ✅ 1.8 — The image and deployment setups

**Goal:** one image, not root, port 3008, three Compose setups. **Design:** §13.4. **Depends on:** 1.4, 1.6.

**Technical:** the template's `Dockerfile` and `deploy/`; `/data` a volume for the SQLite file (Plainwrite keeps no media on disk, `DESIGN.md` §9);
`/api/health` answers `200` once the database is ready.

**Accepts when:** each Compose setup boots from the image and answers health.

**Done as** (2026-11-28): Shopper's Debian `Dockerfile`, `.dockerignore`, `deploy/` (sqld by default, a database file, PostgreSQL 18) and
`scripts/deploy-check.sh`, renamed; the template's `compose.yml` is gone, and the image files are the app's own
(`sovereign.unmanaged`), as in Shopper, since the template's Alpine base has no build of libSQL's native client. `/data` holds the database
file alone. CI builds the image and runs the check. Verified: every setup booting from nothing and again on the same database, on SIGTERM
stopping with 143; the process not root; the hosted setup with secrets as files and a port of its own, sending sign-in to core and refusing a
notice with no token; the image's label equal to the manifest; a wrong setting refused by name. The sign-up page in suite mode still says
making an account is closed rather than going on to core: task 2.2's.

#### ✅ 1.9 — A fake GitHub for tests

**Goal:** an in-process GitHub that answers the calls the provider makes, so every task tests against it. **Design:** §10.1, §11.1.
**Depends on:** 1.2.

**Technical:** a small HTTP server holding repositories in memory: refs, trees (with truncation on demand), blobs, commits with author and committer
(one with no parent too), a branch created, a non-forced ref update that refuses a non-fast-forward, branch protection, statuses, check runs,
deployments, rate-limit headers, token kinds and their permissions, and expiry headers. Its answers are shaped from GitHub's documentation and the
spike's recorded answers (5.1), kept as fixtures. A test switch makes it fail any call once.

**Accepts when:** a test makes a commit of three files on the fake, reads them back at the new head, and sees a racing ref update refused.

**Done as** (2026-11-28): `src/testing/github/`, an HTTP server on the local machine holding repositories in memory, with Git's own object
hashing: refs (a branch made, a non-forced update refusing what is not a fast forward), trees (recursive, cut short on demand), blobs, commits
(with no parent too, author and committer), branch protection, statuses, check runs, deployments, ETags, rate-limit and token-expiry headers,
classic and fine-grained tokens, and a failure planted for one call. A small Astro site of its own to start from, and a site checked out on
this machine listed when `PLAINWRITE_TEST_SITE_DIR` names it. Its answers follow GitHub's documentation; recorded answers come with the spike
(5.1), and the protection and permission messages are its to confirm. Verified: its trees equal Git's own for the sample and for the owner's
sample site; the fast-forward test failing with the check removed.
