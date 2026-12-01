# Plainwrite

Write for your static site in forms and a friendly editor, and publish straight to its GitHub repository. Plainwrite is a git-backed
headless CMS, for Astro first and Jekyll later, and an app of the [Sovereign](https://github.com/sovereignfs/sovereign) suite.

**It is being built, and does none of that yet.** What runs today is sign-in, and projects with members whose owner connects a GitHub
repository with a token and sets its site up with a `plainwrite.json`, on the suite's app template. No entry is shown or edited yet.
[DESIGN.md](DESIGN.md) says what Plainwrite will do, and [ROADMAP.md](ROADMAP.md) in what order.

## What is here

| Where                                            | What                                                                                                                                         |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `DESIGN.md`, `ROADMAP.md`, `docs/`               | What Plainwrite does, the order it is built in, and each task's detail                                                                       |
| `sovereign.manifest.json`                        | The manifest, the one copy: what the instance needs to know to host it (its address paths, the scopes it asks for, its port and health path) |
| `app/`                                           | The pages and routes                                                                                                                         |
| `src/entries/`                                   | Entries found as Astro finds them; a file read and written back byte for byte but where edited; a draft's fields held to its collection's    |
| `src/auth/`                                      | The sign-in ([`@sovereignfs/auth`](https://www.npmjs.com/package/@sovereignfs/auth)): its ways in, who may sign up, the session, its store   |
| `src/provider/`, `src/publish/`                  | GitHub behind one interface, reads kept by commit; and writing a set of changes as one commit with its author and committer                  |
| `src/tokens/`, `src/crypto/`                     | GitHub tokens: checked when saved, sealed under the server's key, never shown back; their owners told before they end                        |
| `src/projects/`, `src/access/`                   | Projects, and who may use what: the list of every page, route and action, and the condition that holds a statement to a project's members    |
| `src/people/`, `src/mail/`                       | The person each account makes, and the mail that confirms an address, resets a password and invites                                          |
| `src/sovereign/`, `app/api/sovereign/`           | Core's back-channel logout, its notice that a person deleted their account, and its request for a person's export                            |
| `instrumentation-node.ts`, `src/db/`             | The settings checked and the two stores made, opened and migrated when the server starts                                                     |
| `migrations/`, `scripts/db-generate.mjs`         | The app store's migrations, generated from `src/db/schema/` (`pnpm db:generate <name>`), never written by hand                               |
| `app/api/health/route.ts`                        | Answers 200 when the database does                                                                                                           |
| `src/`                                           | Code that is not a route, with tests beside it                                                                                               |
| `Dockerfile`, `deploy/`                          | The image, not root, on the manifest's port; and the Compose setups that run it, each with its database                                      |
| `.github/workflows/ci.yml`, `.githooks/pre-push` | The checks CI and the pre-push hook run                                                                                                      |
| `.github/workflows/publish.yml`                  | For a release, or its `vX.Y.Z` tag pushed by hand: checks, then publishes the image to `ghcr.io/<owner>/plainwrite`                          |
| `AGENTS.md`, `CONTRIBUTING.md`, `RELEASING.md`   | The conventions, and how a version is released                                                                                               |

## Checks

`pnpm run verify` runs what the pre-push hook and CI run before a change goes out: formatting (`pnpm format` fixes it), linting,
types, tests and the manifest check. CI runs on a pull request into `main`, before a release and by hand. It also builds the app, checks
the migrations match the schemas, runs the data layer, a fresh start and the first browser tests on sqld, a SQLite file and PostgreSQL,
runs every browser test, and brings the image up on amd64 and arm64.

On a pull request, CI runs only what the change needs (`scripts/ci-changes.sh`): nothing past its first job for documentation alone, and
the image only when the change can affect it. The `skip-ci` label skips every job, and GitHub then counts the required checks as passed.

One test writes to real GitHub and is skipped unless `PLAINWRITE_TEST_GITHUB_TOKEN` and `PLAINWRITE_TEST_GITHUB_REPOSITORY` (`owner/name`)
name a token and a sandbox repository kept for it; it makes a branch under `plainwrite-test/` and leaves it there. It passed on 2026-12-01
against `sovereignfs/fjord-sample-ssg-astro`.

The tests use a throwaway SQLite file. To run them against another database, set `PLAINWRITE_TEST_DB_DIALECT` and the address
(`src/db/test-support.ts`); **they empty it.** GitHub is never called: the tests use a fake one (`src/testing/github/`), and also list a
site checked out on your machine when `PLAINWRITE_TEST_SITE_DIR` names its folder.

`pnpm build && pnpm e2e` runs the built app in Chromium and WebKit, at a desktop's and a phone's width (`pnpm exec playwright install
chromium webkit` once, for the browsers). `pnpm build && pnpm boot-check` starts the built server on the database your settings name
and waits for it to answer.

## Run it on your machine

```bash
pnpm install
cp .env.example .env     # every setting: choose a database (a SQLite file needs no server) and how people sign in
pnpm run dev              # http://localhost:3012
```

The port is `port` in `sovereign.manifest.json`; the `dev` and `start` scripts, `.env.example` and `compose.yml` name the same one, and a
test holds them to it.

## How people sign in

One way, never both. With a core set (`PLAINWRITE_CORE_URL` and its client), people sign in through it alone, and signing out signs out
of core too. Without one, Plainwrite has accounts of its own (`PLAINWRITE_AUTH_LOCAL`, on by default): a password the browser derives before
it is sent, so the server never receives the one a person types. `PLAINWRITE_AUTH_SIGNUP` says who may make an account: `open`, `closed` (the
first account only, the default) or `invite` (the first account, then an invited address, with the link of its waiting invitation to a project). With mail set up (`PLAINWRITE_SMTP_*`), a new account confirms its address by a link before its first sign-in, and a
forgotten password is reset by one; without it, neither exists. [DESIGN.md](DESIGN.md) §13 has the whole of sign-in, some of it still to be
built.

## Build and host it

The image's label (which is how an instance reads the manifest without pulling the image) and its port are made from
`sovereign.manifest.json` by [`@sovereignfs/manifest`](https://www.npmjs.com/package/@sovereignfs/manifest), so build with what it prints:

```bash
eval "docker build $(pnpm exec sovereign-manifest docker-args) -t plainwrite ."
```

An instance hosts a published image with `./sv app add plainwrite --image <image>`; `sv` reads the manifest from the image's label, gives the
app its address, port, database and secrets, and registers it with core. Publishing a version is [RELEASING.md](RELEASING.md)'s.

## Run it with Docker

[`deploy/`](deploy/README.md) runs Plainwrite on its own, with sqld, a database file or PostgreSQL:

```bash
cd deploy && cp .env.example .env     # set at least PLAINWRITE_URL, PLAINWRITE_AUTH_SECRET and PLAINWRITE_ENCRYPTION_KEY
docker compose up -d --build          # http://localhost:3012
```

`scripts/deploy-check.sh` brings every setup up from nothing and checks each (CI runs it).

## Licence

[AGPL-3.0-or-later](LICENSE), since it bundles `@sovereignfs/ui`.
