# Epics

A domain-first map of the work. An epic groups the tasks of one domain. [`ROADMAP.md`](../../ROADMAP.md) is the same tasks in the order they are
built, with their priority and status. [`DESIGN.md`](../../DESIGN.md) is what they build; where a task and the design disagree, the design wins and
the task is corrected. [`docs/workstreams/0001-mvp.md`](../workstreams/0001-mvp.md) runs phase 1's tasks leg by leg.

## Conventions

- **Task IDs are permanent:** `<epic>.<n>`, for example `7.4`. Use them in dependency lists and cross-references. They never appear in branch
  names, commit messages or PR titles, and an ID is never reused, even for a task that was superseded.
- **One task, one branch, one draft PR.** A task is done when its "Accepts when" holds and its PR is merged.
  [Workstream 0001](../workstreams/0001-mvp.md) lands work differently: see its "How work lands".
- **Every task** has a Goal, a Design reference, what it Depends on, Technical detail, and Accepts when. Once done it gains **Done as**: how it was
  done, where, and what was left out. Copying from Shopper, Tally or Foundry is said there, with the files.
- **On completion,** the task's heading here and its row in `ROADMAP.md` are marked ✅ in the same PR, and a change in behaviour adds a line to
  `CHANGELOG.md`.
- **Every task holds these without saying so:** a data-layer test passes on sqld, a `file:` database and PostgreSQL; a new route or operation is
  in `src/access/routes.ts` with a test calling it as a non-member (once 3.2 is in); a call to GitHub goes through `src/provider/` and is tested
  against the fake GitHub (1.9); a new table of a person's or a project's is handled by deletion (once 2.4 and 3.4 are in); no token, entry content
  or email reaches a log; nothing of a repository is executed; a screen works with a keyboard, in light and dark, and at a phone's width; a
  safeguard's test was seen to fail with it switched off.
- **Epic 13 is done in `sovereign`,** following that repository's conventions; its tasks here record what Plainwrite needs.

_Status key: ✅ Done · ⏳ In progress · 📋 Planned · 🚧 Waits on a decision · ➖ Superseded_

## Epics

| #   | Epic                                      | What it holds                                                                                                            | Tasks |
| --- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----- |
| 1   | [Foundation](foundation.md)               | The repository from the template, tooling, configuration, the database, headers, jobs, tests, the image, the fake GitHub | 9     |
| 2   | [Accounts](accounts.md)                   | Standalone accounts, sign-in through core, core's notices, deletion, commit identity                                     | 5     |
| 3   | [Projects and members](projects.md)       | Projects, members and access, invitations, hand-over and deletion                                                        | 4     |
| 4   | [GitHub](github.md)                       | The provider and its reads, tokens, sharing, the commit, build status                                                    | 5     |
| 5   | [The site's model](site-model.md)         | The spike, `plainwrite.json`, reading `content.config.ts`, setting up a site, drift                                      | 5     |
| 6   | [Entries](entries.md)                     | Finding entries, faithful files, field validation, the form, the body editor, MDX                                        | 6     |
| 7   | [Drafts and publishing](publishing.md)    | Drafts, new, moved and deleted entries, media, publish, conflicts, ready for review                                      | 6     |
| 8   | [Screens](screens.md)                     | The frame and home, a project and a collection, an entry, publish and history, settings                                  | 6     |
| 9   | [The suite and a person's data](suite.md) | Core's bell, email and activity; export                                                                                  | 2     |
| 10  | [Release 0.1.0](release.md)               | Seed and demo site, documents, security review, release, hosting                                                         | 5     |
| 11  | [Phase 2](phase-2.md)                     | Jekyll, GitLab, Forgejo, previews, pull requests, data collections, MDX blocks, review                                   | 8     |
| 12  | [Later](later.md)                         | GitHub App, content API, visual editing, object storage, scheduling, generators, encryption, offline, passkeys           | 9     |
| 13  | [Upstream, in `sovereign`](upstream.md)   | The Markdown editor, the source editor and compare view, the port table                                                  | 3     |
