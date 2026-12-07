# Plainwrite

Write for your static site in forms and a friendly editor, and publish straight to its GitHub repository. Plainwrite is a git-backed
headless CMS, for Astro first and Jekyll later, and an app of the [Sovereign](https://github.com/sovereignfs/sovereign) suite.

**What it does today** (0.1.0, the first release): a person connects an Astro site's GitHub repository with a personal access token, and may share
that token with the project's members. Plainwrite drafts the site's `plainwrite.json` from its `content.config.ts` without running it. Members write
entries in a field form and a Markdown editor (MDX as source), with images from the project's library, and their drafts are saved as they type. An
editor publishes them as one commit, sees a change made elsewhere and settles it, and watches the host build the site. It runs on its own with accounts
of its own, or hosted by a Sovereign instance with sign-in through it. [DESIGN.md](DESIGN.md) says what Plainwrite does and why, [ROADMAP.md](ROADMAP.md)
in what order it was built, and the [site owner's guide](docs/guide.md) how to use it.

## Run it for your site

Alone, with accounts of its own:

```bash
pnpm install
cp .env.example .env     # see "Every setting" below: at least the address, the two secrets and a database (a SQLite file needs no server)
pnpm run dev             # http://localhost:3008
```

Or as an app of a Sovereign instance, which gives it its address, its database, its two secrets and its core (`sv app add plainwrite`), and
people sign in through the instance. An operator also grants it the app scopes `notifications:send`, `email:send` and `activity:write` (core-app §3.7.1), so that
its notices reach core's bell, mail and activity; without them Plainwrite's own bell is all, and nothing else changes. In either case a person signs in,
makes a project with its repository and a token, as the [guide](docs/guide.md) says.

### Try it with no network: the seed

```bash
pnpm seed                # makes a realistic Plainwrite on a fake GitHub, and keeps the fake running until Ctrl-C
```

In another terminal, with `PLAINWRITE_GITHUB_API_URL` set to the address `pnpm seed` prints (`http://127.0.0.1:3014`), start `pnpm run dev` and sign in with
`asha@example.test`, `ben@example.test`, `chen@example.test` or `dana@example.test` and the password `plainwrite-development-only`. **Asha** owns _Field
notes_, whose token is shared with **Ben**, its editor, and **Chen**, its contributor: it has a draft marked ready, a draft in conflict, a draft that
deletes a post, and publishes whose builds are live, building, failed and not reported. **Dana** owns _Agency site_, which is not shared, so Ben is asked
for a token of his own when he presses Publish. `pnpm seed` replaces the last seed, `pnpm seed -- --remove` takes it away, and it refuses
`NODE_ENV=production` and a database that is not on this machine, since its accounts have a password that is written in its source.

## Every setting

Settings are read from the environment when the server starts, and a wrong or missing one stops it, naming the setting and never its value. A
secret may be given as `NAME_FILE=/path` instead of `NAME=value`. [`.env.example`](.env.example) has each of them with its comment.

| Setting                                                                                                                    | What it is                                                                                                                                                                                        |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PLAINWRITE_URL`                                                                                                           | The address people use, with no path: `https`, except on localhost.                                                                                                                               |
| `PLAINWRITE_AUTH_SECRET`                                                                                                   | Signs sessions; at least 32 characters.                                                                                                                                                           |
| `PLAINWRITE_ENCRYPTION_KEY`                                                                                                | Seals the GitHub tokens people save; 32 random bytes. Keep it apart from the database's backups: without it the saved tokens cannot be read.                                                      |
| `PLAINWRITE_ENCRYPTION_KEY_PREVIOUS`                                                                                       | While moving to a new key: the old one, until the server has sealed every token anew (within the hour).                                                                                           |
| `PLAINWRITE_CORE_URL`, `PLAINWRITE_CORE_CLIENT_ID`, `PLAINWRITE_CORE_CLIENT_SECRET`                                        | A Sovereign instance to sign people in through: all three or none. With them Plainwrite's own accounts are off.                                                                                   |
| `PLAINWRITE_AUTH_LOCAL`                                                                                                    | Plainwrite's own accounts: `true` or `false` (default `true` with no core).                                                                                                                       |
| `PLAINWRITE_AUTH_SIGNUP`                                                                                                   | Who may make an account: `open`, `closed` (the first only, the default) or `invite`.                                                                                                              |
| `PLAINWRITE_AUTH_PASSWORD_MIN_LENGTH`                                                                                      | The shortest password (default 8).                                                                                                                                                                |
| `PLAINWRITE_AUTH_TRUSTED_ORIGINS`, `PLAINWRITE_AUTH_TRUSTED_PROXIES`                                                       | Other origins the sign-in accepts requests from, and proxies whose forwarded addresses it trusts.                                                                                                 |
| `PLAINWRITE_DB_DIALECT`                                                                                                    | `sqld` (default), `sqlite` (a file) or `postgres`.                                                                                                                                                |
| `PLAINWRITE_SQLITE_URL`                                                                                                    | The SQLite file, as `file:./data/plainwrite.db`.                                                                                                                                                  |
| `PLAINWRITE_SQLD_URL`, `PLAINWRITE_SQLD_ADMIN_URL`                                                                         | sqld's address and its admin address.                                                                                                                                                             |
| `PLAINWRITE_POSTGRES_URL`, `PLAINWRITE_POSTGRES_POOL_MAX`                                                                  | PostgreSQL's address, and the most connections Plainwrite may hold in all (default 10).                                                                                                           |
| `PLAINWRITE_DB_CONNECT_TIMEOUT_MS`                                                                                         | How long to wait for a database that is still starting (default 30000).                                                                                                                           |
| `PLAINWRITE_MIGRATIONS_DIR`                                                                                                | Where the migrations are, when not `migrations/` beside the server.                                                                                                                               |
| `PLAINWRITE_SMTP_HOST`, `PLAINWRITE_SMTP_PORT`, `PLAINWRITE_SMTP_USER`, `PLAINWRITE_SMTP_PASSWORD`, `PLAINWRITE_SMTP_FROM` | Mail, optional. With it a new account confirms its address, a forgotten password is reset by a link, an invitation is mailed, and notices worth a mail are sent; without it none of those exists. |
| `PLAINWRITE_WORKER`                                                                                                        | Background jobs in this process: `on` (default) or `off`. Off in all but one process when several share a database.                                                                               |
| `PLAINWRITE_LIMIT_PROJECTS_PER_PERSON`                                                                                     | Projects a person owns (default 20).                                                                                                                                                              |
| `PLAINWRITE_LIMIT_PROJECT_MEMBERS`                                                                                         | Members of a project (default 50).                                                                                                                                                                |
| `PLAINWRITE_LIMIT_MEDIA_FILE_MB`                                                                                           | Megabytes of an uploaded image (default 10).                                                                                                                                                      |
| `PLAINWRITE_LIMIT_DRAFT_BODY_KB`                                                                                           | Kilobytes of a draft's body (default 1024).                                                                                                                                                       |
| `PLAINWRITE_LIMIT_PROJECT_DRAFTS`                                                                                          | Drafts a project holds (default 1000).                                                                                                                                                            |
| `PLAINWRITE_LIMIT_PUBLISH_FILES`                                                                                           | Files one publish writes (default 100).                                                                                                                                                           |
| `PLAINWRITE_GITHUB_API_URL`                                                                                                | Where GitHub's REST API is, when it is not GitHub's own (GitHub Enterprise Server: `https://host/api/v3`); `https`, except on localhost, since every call carries a token.                        |

## What is here

| Where                                            | What                                                                                                                                                 |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DESIGN.md`, `ROADMAP.md`, `docs/`               | What Plainwrite does, the order it is built in, and each task's detail                                                                               |
| `sovereign.manifest.json`                        | The manifest, the one copy: what the instance needs to know to host it (its address paths, the scopes it asks for, its port and health path)         |
| `app/`                                           | The pages and routes                                                                                                                                 |
| `src/entries/`, `src/drafts/`, `src/editor/`     | Entries found as Astro finds them; a file read and written back byte for byte but where edited; drafts, saved as the person types; the body's editor |
| `src/media/`, `src/publish/`                     | The library of images; and publishing: one commit of the drafts and the images they use, conflicts, the host's build                                 |
| `src/frame/`, `src/notices/`, `src/seed/`        | The frame of every page and its bell; notices to Plainwrite's bell, core's and mail; the development seed                                            |
| `src/auth/`                                      | The sign-in ([`@sovereignfs/auth`](https://www.npmjs.com/package/@sovereignfs/auth)): its ways in, who may sign up, the session, its store           |
| `src/provider/`, `src/publish/`                  | GitHub behind one interface, reads kept by commit; and writing a set of changes as one commit with its author and committer                          |
| `src/tokens/`, `src/crypto/`                     | GitHub tokens: checked when saved, sealed under the server's key, never shown back; their owners told before they end                                |
| `src/projects/`, `src/access/`                   | Projects, and who may use what: the list of every page, route and action, and the condition that holds a statement to a project's members            |
| `src/people/`, `src/mail/`                       | The person each account makes, and the mail that confirms an address, resets a password and invites                                                  |
| `src/sovereign/`, `app/api/sovereign/`           | Core's back-channel logout, its notice that a person deleted their account, and its request for a person's export                                    |
| `instrumentation-node.ts`, `src/db/`             | The settings checked and the two stores made, opened and migrated when the server starts                                                             |
| `migrations/`, `scripts/db-generate.mjs`         | The app store's migrations, generated from `src/db/schema/` (`pnpm db:generate <name>`), never written by hand                                       |
| `app/api/health/route.ts`                        | Answers 200 when the database does                                                                                                                   |
| `src/`                                           | Code that is not a route, with tests beside it                                                                                                       |
| `Dockerfile`, `deploy/`                          | The image, not root, on the manifest's port; and the Compose setups that run it, each with its database                                              |
| `.github/workflows/ci.yml`, `.githooks/pre-push` | The checks CI and the pre-push hook run                                                                                                              |
| `.github/workflows/publish.yml`                  | For a release, or its `vX.Y.Z` tag pushed by hand: checks, then publishes the image to `ghcr.io/<owner>/plainwrite`                                  |
| `AGENTS.md`, `CONTRIBUTING.md`, `RELEASING.md`   | The conventions, and how a version is released                                                                                                       |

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

The port is `port` in `sovereign.manifest.json`; the `dev` and `start` scripts, `.env.example` and `compose.yml` name the same one, and a
test holds them to it.

## How people sign in

One way, never both. With a core set (`PLAINWRITE_CORE_URL` and its client), people sign in through it alone, and signing out signs out
of core too. Without one, Plainwrite has accounts of its own (`PLAINWRITE_AUTH_LOCAL`, on by default): a password the browser derives before
it is sent, so the server never receives the one a person types. `PLAINWRITE_AUTH_SIGNUP` says who may make an account: `open`, `closed` (the
first account only, the default) or `invite` (the first account, then an invited address, with the link of its waiting invitation to a project). With mail set up (`PLAINWRITE_SMTP_*`), a new account confirms its address by a link before its first sign-in, and a
forgotten password is reset by one; without it, neither exists. [DESIGN.md](DESIGN.md) §13 has the whole of sign-in.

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
docker compose up -d --build          # http://localhost:3008
```

`scripts/deploy-check.sh` brings every setup up from nothing and checks each (CI runs it).

## Licence

[AGPL-3.0-or-later](LICENSE), since it bundles `@sovereignfs/ui`.
