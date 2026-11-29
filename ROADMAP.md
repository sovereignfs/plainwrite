# Roadmap

The order of work. **This file tracks progress; it does not define behaviour.** [`DESIGN.md`](DESIGN.md) says what Plainwrite does, and where it
disagrees with this file, this file is stale and should be corrected. The detail of every task, with its technical notes and what makes it done, is
in [`docs/epics/`](docs/epics/README.md). Phase 1 is run leg by leg by [workstream 0001](docs/workstreams/0001-mvp.md); its legs are this file's
milestones.

State as of 2026-11-29: **milestones A, B, C and E are done.** An owner connects a repository with a token and sets its site up with a
`plainwrite.json` drafted from its content config, and is warned where the two drift apart; no entry is edited yet. **Milestone D is not done:**
4.4's commit has met only the fake GitHub, and its run against a sandbox repository, which the milestone names, waits for one; the site tasks
that build on it (5.4, 5.5) are done on that footing. Leg 4 passed its review gate with that run still open, to be made before leg 6; leg 5
begins. Every question raised so far is settled (`DESIGN.md` §22).
The first row not done, with its dependencies met, is what the order recommends.

_Status key: ✅ Done · ⏳ In progress · 📋 Planned · 🚧 Waits on a decision · ➖ Superseded_

_Priority:_ **P0** nothing else can stand without it · **P1** the product · **P2** needed before the release · **P3** can follow the release if it
must

## How this is ordered

The suite's order (building-an-app in `sovereign`), as Shopper and Foundry follow it: conventions, configuration, database, sign-in, then the
product, then the image and the release. Within the product:

1. **Facts before code** (B): the spike (5.1) confirms what Astro and GitHub actually do, and its fixtures feed the fake GitHub, before anything
   is built on them.
2. **Access before GitHub** (C, D): who may do what is in place before a token is stored, so that no call to GitHub is made outside `src/access/`.
3. **The site's model before entries** (E, F): nothing is editable until `plainwrite.json` is loaded.
4. **Faithful files before drafts** (F, G): reading and writing a file without loss is proved on a corpus before a draft is ever published.
5. **The screens** (H), then **the suite** (I), then **0.1.0** (J).

**Epic 13 is work in `sovereign`,** tracked here because Plainwrite waits on it.

## Phase 1 (0.1.0, the MVP)

### Milestone A — Foundation ✅

The repository can hold the app. Nothing a person would notice. **Done when** an empty database boots on all three forms from the image, and the
fake GitHub answers a commit.

| #   | ID                              | Task                              | Priority | Depends on | Status |
| --- | ------------------------------- | --------------------------------- | -------- | ---------- | ------ |
| 1   | [1.1](docs/epics/foundation.md) | The repository, from the template | P0       | —          | ✅     |
| 2   | [1.2](docs/epics/foundation.md) | Format, lint, test tooling and CI | P0       | 1.1        | ✅     |
| 3   | [1.3](docs/epics/foundation.md) | Configuration and start-up        | P0       | 1.2        | ✅     |
| 4   | [1.4](docs/epics/foundation.md) | The database layer                | P0       | 1.3        | ✅     |
| 5   | [1.5](docs/epics/foundation.md) | Headers, CSP and the access list  | P0       | 1.3        | ✅     |
| 6   | [1.6](docs/epics/foundation.md) | The job runner                    | P0       | 1.4        | ✅     |
| 7   | [1.9](docs/epics/foundation.md) | A fake GitHub for tests           | P0       | 1.2        | ✅     |
| 8   | [1.7](docs/epics/foundation.md) | Browser tests                     | P0       | 1.4, 1.9   | ✅     |
| 9   | [1.8](docs/epics/foundation.md) | The image and deployment setups   | P0       | 1.4, 1.6   | ✅     |

### Milestone B — The spike ✅

**Done when** every question of 5.1 has an answer with its source, and the owner has seen any answer that changes a decision. **A gate.**

| #   | ID                              | Task                               | Priority | Depends on | Status |
| --- | ------------------------------- | ---------------------------------- | -------- | ---------- | ------ |
| 10  | [5.1](docs/epics/site-model.md) | Spike: Astro and GitHub, confirmed | P0       | —          | ✅     |

### Milestone C — Accounts and projects ✅

**Done when** a person signs up alone, makes a project, and invites a second as an editor and a third as a contributor, and a non-member reaches
nothing of it.

| #   | ID                            | Task                                                | Priority | Depends on | Status |
| --- | ----------------------------- | --------------------------------------------------- | -------- | ---------- | ------ |
| 11  | [2.1](docs/epics/accounts.md) | Standalone accounts and sign-up                     | P0       | 1.4        | ✅     |
| 12  | [3.1](docs/epics/projects.md) | Projects                                            | P0       | 2.1        | ✅     |
| 13  | [3.2](docs/epics/projects.md) | Members and access: the permission in the statement | P0       | 3.1        | ✅     |
| 14  | [3.3](docs/epics/projects.md) | Invitations                                         | P1       | 3.2        | ✅     |
| 15  | [2.5](docs/epics/accounts.md) | Commit identity                                     | P1       | 2.1        | ✅     |

### Milestone D — GitHub

**Done when** an owner connects a repository with a token, shares it or not, and a commit of several files with the right author and committer
lands on the fake and on a sandbox repository.

| #   | ID                            | Task                                      | Priority | Depends on | Status |
| --- | ----------------------------- | ----------------------------------------- | -------- | ---------- | ------ |
| 16  | [4.1](docs/epics/github.md)   | The provider and its reads                | P0       | 1.9, 5.1   | ✅     |
| 17  | [4.2](docs/epics/github.md)   | Tokens: storing, checking, expiry         | P0       | 4.1, 3.2   | ✅     |
| 18  | [4.3](docs/epics/github.md)   | Sharing, and choosing a token             | P0       | 4.2        | ✅     |
| 19  | [4.4](docs/epics/github.md)   | One commit of many files                  | P0       | 4.1, 4.3   | ⏳     |
| 20  | [3.4](docs/epics/projects.md) | Hand-over, removal and deleting a project | P1       | 3.2, 4.2   | ✅     |
| 21  | [2.4](docs/epics/accounts.md) | Deleting an account                       | P0       | 3.4, 4.2   | ✅     |

### Milestone E — The site's model ✅

**Done when** journey 1 works through routes: a connected Astro site gets a drafted `plainwrite.json` from `content.config.ts`, committed, and drift
is warned of.

| #   | ID                              | Task                                           | Priority | Depends on    | Status |
| --- | ------------------------------- | ---------------------------------------------- | -------- | ------------- | ------ |
| 22  | [5.2](docs/epics/site-model.md) | `plainwrite.json`: its schema and loading      | P0       | 5.1           | ✅     |
| 23  | [5.3](docs/epics/site-model.md) | Reading `content.config.ts` without running it | P0       | 5.1           | ✅     |
| 24  | [5.4](docs/epics/site-model.md) | Setting up a site                              | P0       | 5.2, 5.3, 4.4 | ✅     |
| 25  | [5.5](docs/epics/site-model.md) | Drift between Astro and Plainwrite             | P2       | 5.3, 5.4      | ✅     |

### Milestone F — Entries

**Done when** every entry of the corpus round-trips byte for byte, and an entry's fields and body are edited in the form and the editor.

| #   | ID                             | Task                                             | Priority | Depends on | Status |
| --- | ------------------------------ | ------------------------------------------------ | -------- | ---------- | ------ |
| 26  | [13.1](docs/epics/upstream.md) | A rich Markdown editor (`sovereign`)             | P1       | —          | 📋     |
| 27  | [13.2](docs/epics/upstream.md) | A source editor and a compare view (`sovereign`) | P1       | —          | 📋     |
| 28  | [6.2](docs/epics/entries.md)   | Reading and writing an entry's file, faithfully  | P0       | 1.2        | ✅     |
| 29  | [6.1](docs/epics/entries.md)   | Finding entries                                  | P0       | 4.1, 5.2   | 📋     |
| 30  | [6.3](docs/epics/entries.md)   | Field validation                                 | P0       | 5.2        | 📋     |
| 31  | [6.4](docs/epics/entries.md)   | The field form                                   | P1       | 6.3        | 📋     |
| 32  | [6.5](docs/epics/entries.md)   | The body editor                                  | P1       | 13.1, 6.2  | 📋     |
| 33  | [6.6](docs/epics/entries.md)   | MDX in the source editor                         | P1       | 13.2, 6.2  | 📋     |

### Milestone G — Drafts and publishing

**Done when** journeys 2 to 4 work through routes: drafts saved, media uploaded, one commit per publish, a conflict shown and resolved, build
status read.

| #   | ID                              | Task                             | Priority | Depends on              | Status |
| --- | ------------------------------- | -------------------------------- | -------- | ----------------------- | ------ |
| 34  | [7.1](docs/epics/publishing.md) | Drafts                           | P0       | 6.2, 3.2                | 📋     |
| 35  | [7.2](docs/epics/publishing.md) | New, renamed and deleted entries | P0       | 7.1                     | 📋     |
| 36  | [7.3](docs/epics/publishing.md) | Media                            | P0       | 4.4                     | 📋     |
| 37  | [7.4](docs/epics/publishing.md) | Publish                          | P0       | 7.2, 7.3, 4.4, 6.3, 2.5 | 📋     |
| 38  | [7.5](docs/epics/publishing.md) | Conflicts                        | P0       | 7.4, 13.2               | 📋     |
| 39  | [7.6](docs/epics/publishing.md) | Ready for review                 | P2       | 7.1                     | 📋     |
| 40  | [4.5](docs/epics/github.md)     | Build status                     | P1       | 4.1                     | 📋     |

### Milestone H — The screens

**Done when** journeys 1 to 5 of `DESIGN.md` §3 work in a browser and on a phone, with a keyboard, in light and dark.

| #   | ID                           | Task                           | Priority | Depends on                   | Status |
| --- | ---------------------------- | ------------------------------ | -------- | ---------------------------- | ------ |
| 41  | [8.1](docs/epics/screens.md) | The frame and home             | P1       | 3.1, 2.1                     | 📋     |
| 42  | [8.2](docs/epics/screens.md) | A project and a collection     | P1       | 8.1, 6.1, 4.5, 7.3           | 📋     |
| 43  | [8.3](docs/epics/screens.md) | An entry                       | P1       | 8.2, 6.4, 6.5, 6.6, 7.1, 7.3 | 📋     |
| 44  | [8.4](docs/epics/screens.md) | Publish, conflicts and history | P1       | 8.3, 7.4, 7.5                | 📋     |
| 45  | [8.5](docs/epics/screens.md) | Project settings               | P1       | 8.2, 4.3, 3.3, 3.4, 5.4      | 📋     |
| 46  | [8.6](docs/epics/screens.md) | Account settings               | P1       | 8.1, 2.5, 4.2                | 📋     |

### Milestone I — The suite, and the person's data

**Done when** Plainwrite signs in through core, honours both notices, notifies through core's bell, and an account's export holds its drafts.

| #   | ID                            | Task                            | Priority | Depends on    | Status |
| --- | ----------------------------- | ------------------------------- | -------- | ------------- | ------ |
| 47  | [2.2](docs/epics/accounts.md) | Sign-in through core            | P0       | 2.1           | 📋     |
| 48  | [2.3](docs/epics/accounts.md) | Core's notices                  | P0       | 2.2, 2.4      | 📋     |
| 49  | [9.1](docs/epics/suite.md)    | Core's bell, email and activity | P2       | 2.2, 7.6, 4.2 | 📋     |
| 50  | [9.2](docs/epics/suite.md)    | Export of an account            | P2       | 7.1, 2.5      | 📋     |

### Milestone J — Release 0.1.0

**Done when** 0.1.0 is published and hosted on the live instance.

| #   | ID                             | Task                                         | Priority | Depends on         | Status |
| --- | ------------------------------ | -------------------------------------------- | -------- | ------------------ | ------ |
| 51  | [10.1](docs/epics/release.md)  | Development seed and a demo site             | P1       | 7.4, 5.4           | 📋     |
| 52  | [13.3](docs/epics/upstream.md) | Plainwrite's port in the guide (`sovereign`) | P3       | —                  | 📋     |
| 53  | [10.2](docs/epics/release.md)  | Documents                                    | P2       | 1.8, 5.2           | 📋     |
| 54  | [10.3](docs/epics/release.md)  | Security review of phase 1                   | P2       | 7.5, 8.5, 9.2, 2.3 | 📋     |
| 55  | [10.4](docs/epics/release.md)  | Release 0.1.0                                | P2       | 10.3, 10.2         | 📋     |
| 56  | [10.5](docs/epics/release.md)  | Hosting on an instance                       | P2       | 10.4               | 📋     |

## Phase 2 — candidates, ordered when 0.1.0 is out

[Epic 11](docs/epics/phase-2.md): Jekyll (11.1), GitLab (11.2), Forgejo and Gitea (11.3), previews of drafts (11.4), publishing by pull request
(11.5), data collections (11.6), MDX components as blocks (11.7), review (11.8).

## Later — chosen, not yet ordered

[Epic 12](docs/epics/later.md): a GitHub App (12.1), a content API (12.2), visual editing (12.3), media in object storage (12.4), scheduled
publishing (12.5), more generators (12.6), end-to-end encryption (12.7), offline writing (12.8), passkeys and an authenticator app (12.9).
