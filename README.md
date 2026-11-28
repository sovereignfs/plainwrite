# Plainwrite

Write for your static site in forms and a friendly editor, and publish straight to its GitHub repository. Plainwrite is a git-backed
headless CMS, for Astro first and Jekyll later, and an app of the [Sovereign](https://github.com/sovereignfs/sovereign) suite.

**It is being built, and does none of that yet.** What runs today is sign-in and an empty home page, on the suite's app template.
[DESIGN.md](DESIGN.md) says what Plainwrite will do, and [ROADMAP.md](ROADMAP.md) in what order.

## What is here

| Where                                            | What                                                                                                                                         |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `DESIGN.md`, `ROADMAP.md`, `docs/`               | What Plainwrite does, the order it is built in, and each task's detail                                                                       |
| `sovereign.manifest.json`                        | The manifest, the one copy: what the instance needs to know to host it (its address paths, the scopes it asks for, its port and health path) |
| `app/`                                           | The pages and routes                                                                                                                         |
| `lib/sign-in.ts`, `lib/session.ts`               | The sign-in ([`@sovereignfs/auth`](https://www.npmjs.com/package/@sovereignfs/auth)): its ways in, from the settings, and the session        |
| `lib/sovereign.ts`, `lib/stores.ts`              | Core as a way in: the SDK, and where it keeps refresh tokens (the database; encrypted)                                                       |
| `lib/notices.ts`, `app/api/sovereign/`           | Core's back-channel logout, its notice that a person deleted their account, and its request for a person's export                            |
| `instrumentation.ts`, `lib/migrate.ts`           | The app applies its own migrations (`migrations/`) when it starts, each once                                                                 |
| `app/api/health/route.ts`                        | Answers 200 when the database does                                                                                                           |
| `src/`                                           | Code that is not a route, with tests beside it                                                                                               |
| `Dockerfile`, `compose.yml`                      | The image, not root, on the manifest's port; and the app with a PostgreSQL database on your own machine                                      |
| `.github/workflows/ci.yml`, `.githooks/pre-push` | The checks CI and the pre-push hook run                                                                                                      |
| `.github/workflows/publish.yml`                  | On a `vX.Y.Z` tag of a commit on `main`, builds the image and publishes it to `ghcr.io/<owner>/<repository>`                                 |
| `AGENTS.md`, `CONTRIBUTING.md`, `RELEASING.md`   | The conventions, and how a version is released                                                                                               |

## Checks

`pnpm run verify` runs what the pre-push hook and CI run before a change goes out: formatting (`pnpm format` fixes it), linting,
types, tests and the manifest check. CI also builds the app.

## Run it on your machine

```bash
pnpm install
cp .env.example .env     # choose a database (a SQLite file needs no server), and a core you can reach to sign in through one
pnpm run dev              # http://localhost:3012
```

The port is `port` in `sovereign.manifest.json`; the `dev` and `start` scripts, `.env.example` and `compose.yml` name the same one, and a
test holds them to it.

## How people sign in

`PLAINWRITE_AUTH_LOCAL` turns on accounts of the app's own: a password the browser derives before it is sent, so the app never receives
the one a person types, and their sessions. `PLAINWRITE_CORE_URL` turns on core as a way in, "Continue with Sovereign"; with core the only
way in, the sign-in page sends a person straight on to it. Without a core address the app's own accounts are on; with one they are off unless
`PLAINWRITE_AUTH_LOCAL=true`. `PLAINWRITE_AUTH_SIGNUP` says who may make an account: `open`, or `closed` (the first account only). Signing out
of an app an instance hosts signs out of core too. [DESIGN.md](DESIGN.md) §13 says how sign-in will work when it is built.

## Build and host it

The image's label (which is how an instance reads the manifest without pulling the image) and its port are made from
`sovereign.manifest.json` by [`@sovereignfs/manifest`](https://www.npmjs.com/package/@sovereignfs/manifest), so build with what it prints:

```bash
eval "docker build $(pnpm exec sovereign-manifest docker-args) -t plainwrite ."
```

An instance hosts a published image with `./sv app add plainwrite --image <image>`; `sv` reads the manifest from the image's label, gives the
app its address, port, database and secrets, and registers it with core. Publishing a version is [RELEASING.md](RELEASING.md)'s.

## Run it with Docker

`compose.yml` starts the app and a PostgreSQL database for it:

```bash
cp .env.example .env              # and, to sign in through an instance too, a core you can reach and its client there
docker compose up --build         # http://localhost:3012
```

## Licence

[AGPL-3.0-or-later](LICENSE), since it bundles `@sovereignfs/ui`.
