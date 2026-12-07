# Epic 3: Projects and members

## Status

✅ Done (2026-11-28).

## Overview

A project is one site: one repository, one branch, its members and its drafts. Access is membership, held in the statement.

## Related

[`DESIGN.md`](../../DESIGN.md) §5.2, §12

## Tasks

#### ✅ 3.1 — Projects

**Goal:** make, rename and list projects. **Design:** §12. **Depends on:** 2.1.

**Technical:** `project`; a project is made with its name only and connected to a repository by 4.2 and 5.4; projects per person (§17).

**Accepts when:** a person makes, renames and lists their projects, and the limit is refused in words.

**Done as:** `project` and `member` (migration `0002_add_projects`) and their operations in `src/projects/`; a home page that lists them, a page
to make one, each project's page, and its settings with the name, for its owner. `member` is made here, with the owner's row, so that no
statement ever reaches a project any other way: `memberMay` (`src/access/membership.ts`) is that condition, so far with `view` and `manage`. A
name is one line of 80 characters at most. The limit is counted inside the transaction after writing the maker's own row, which makes two at
once take turns (a test fails without it on PostgreSQL). `app/not-found.tsx` says the same for an address with nothing at it and one that is
not the person's. **Left out:** the repository's columns and `token_shared` (4.2, 4.3, 5.4); the other roles' operations and the access test of
every route (3.2); the suite's frame (8.1).

**Since:** a project is made connected, with an optional description of one line and 160 characters (migration
`0011_add_project_description`): the new project's dialog (8.1) asks for its name, description, repository and the maker's GitHub token, and
`createConnected` (`src/tokens/service.ts`) has GitHub check the token before keeping anything, then makes the project, its owner's row and
their token in one transaction (`createConnectedProject`, `src/tokens/store.ts`), so a refused token leaves nothing behind. Its settings save
the name and the description together (`editProject`).

#### ✅ 3.2 — Members and access: the permission in the statement

**Goal:** owner, editor, contributor; nothing of a project reachable without membership. **Design:** §5.2, §12. **Depends on:** 3.1.

**Technical:** `member`; `src/access/routes.ts` listing every route and operation with its role; every query joins membership; a refusal reads as
not found; the role table of §12, with "publish" an operation of its own that only owners and editors hold.

**Accepts when:** every listed route, called as a non-member, answers not found, and as a contributor where an editor is needed, is refused; a test
fails when a route is not listed.

**Done as:** `ROLES` (`src/access/membership.ts`) is §12's table as operations, `publish` one of its own; `memberMay` holds a statement to the
members who may do one. `src/projects/members.ts` lists a project's members and makes one an editor or a contributor, both for its owner,
shown in its settings; a member made a contributor loses their token for the project with the change. `src/access/access.test.ts` calls
every entry of `routes.ts` that belongs to a project as a stranger and as each role short of it, expects not found and nothing changed, and
as each role allowed; a new entry fails it until it has a call. Nothing yet needs an editor, so that case is held by the test's shape and
the roles' own test until media and publishing add one. **Left out:** removing a member and handing ownership over (3.4); inviting (3.3).

**Since then:** an act may wait for another to end, and PostgreSQL then judges memberships as they stood before the wait. So whatever an owner
does to a project, and saving a token, holds the project's row and then the acting member's own before it changes anything
(`src/access/hold.ts`); deleting an account holds each project it passes on in the same way; and a hand-over reads whether the new owner is a
member only once their person's row is held. `src/access/waiting.test.ts` runs each beside the change that should stop it, on PostgreSQL
only.

#### ✅ 3.3 — Invitations

**Goal:** invite by email, or from core's directory when hosted, with a role. **Design:** §12, §13.2. **Depends on:** 3.2.

**Technical:** Shopper's invitations with `project_id` and `role`: a random token stored hashed, compared in constant time, claimed once; the link
survives sign-up and core's round trip; Plainwrite's mail alone, core's directory and mail when hosted (after 2.2).

**Accepts when:** an invitation is claimed once, by whoever holds it, with the role it named, and its page reveals only the inviter's name.

**Done as:** `invitation` (migration `0003_add_invitations`) and `src/projects/invitations.ts`, copied in shape from Shopper's: the token, its hash
and constant-time check, 14 days, 20 waiting, and joining in one transaction that claims the link, counts the members and adds one. The owner invites
and revokes in a project's settings; `/invite/<token>` shows who invited and nothing else, and the link is kept through signing in, making an account
and confirming its address. Under `invite`, sign-up sends the token and a waiting one admits an account for the address it was sent to and no other
(`heldInRequest`), so a link passed on makes none; making the account does not use the link up. The message is sent at once by Plainwrite's own
mailer, and when it fails the link is still shown. Making invitations is rate limited per person (`src/limits/rate.ts`, from Shopper). **Left out:**
core's directory and mail (after 2.2 and 9.1); the bell's notice and the mail outbox (9.1); sending again, which is revoking and inviting anew.

#### ✅ 3.4 — Hand-over, removal and deleting a project

**Goal:** a project changes hands or leaves nothing behind. **Design:** §12. **Depends on:** 3.2, 4.2.

**Technical:** ownership handed to a member in one transaction, the shared token dropped and the new owner asked for theirs (4.3); a removed
member's token deleted; deleting a project in a claimed background job (drafts, tokens, members, publishes, cache) after its name is
typed. The repository is never called.

**Accepts when:** after deletion no row names the project, the job interrupted and rerun finishes cleanly, and the fake GitHub saw
no call.

**Done as:** `src/projects/lifecycle.ts`: leaving, removing a member (their token with them), handing over (`transferOwnership`, also for 2.4)
and deleting, which marks the project (`project.deleted_at`, migration `0007_add_project_deletion`), takes its members, invitations and
tokens at once, and leaves the rest and the row to a job that empties every table a project has rows in (`PROJECT_TABLES`, held to the
schema by a test), one project a transaction. At hand-over a shared token is removed and sharing stays on only while the new owner has none
(`DESIGN.md` §12). The owner does these from the settings, a member leaves from the project's page. **Left out:** drafts and publishes, which
do not exist yet and must join `PROJECT_TABLES` when they do.
