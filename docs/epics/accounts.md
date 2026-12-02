# Epic 2: Accounts

## Status

⏳ In progress.

## Overview

People who sign in to Plainwrite. **As Shopper's sign-in** (Shopper's `DESIGN.md` §15, the suite's current model): `@sovereignfs/auth`, suite mode
through core or standalone with local accounts, never both. A password never reaches the server: the package's pages send a sign-in value derived
from it in the browser, salted by an id the vault makes once. Phase 1 has no end-to-end encryption, so no key is made from it and nothing else of the
vault is used.

## Related

[`DESIGN.md`](../../DESIGN.md) §13, §16 · Shopper's `docs/epics/accounts.md` and ADR 0001 · `sovereign`'s `docs/specs/auth.md`

## Tasks

#### ✅ 2.1 — Standalone accounts and sign-up

**Goal:** sign-up, sign-in and password reset with Plainwrite's own accounts. **Design:** §13.1. **Depends on:** 1.4.

**Technical:** Shopper's `src/auth/` on `@sovereignfs/auth`'s preset, renamed, without Shopper's encryption keys and recovery kit; the design
system's `SignInForm`, `SignUpForm` and reset pair; `PLAINWRITE_AUTH_LOCAL=true`; `PLAINWRITE_AUTH_SIGNUP` (`open`, `closed`, `invite`) as one
policy in the user-creation hook (`DESIGN.md` §13); making an account makes its `person`. What counts as holding an invitation is 3.3's.

**Accepts when:** the first account is made, a second is refused or allowed as the policy says, one holding an invitation is made under `invite`,
and a password is reset only with mail set up.

**Done as:** the sign-in moved from the template's `lib/` into `src/auth/` (`server.ts`, `session.ts`, `client.ts`, `sovereign.ts`), core's
notices into `src/sovereign/` and the sealing into `src/crypto/`. `createAuth` builds the instance from what it is given, so the tests run the
server's own against all three databases. Copying from Shopper: the mailer, the SMTP and in-memory mailers, the two messages, the mail-only
routes, the reset page's address lookup and the tests' harness, renamed. `src/auth/policy.ts`: `open` and `closed` are the package's rules, and
`invite` is its `closed` with an invitation let through first; until 3.3 nobody holds one, so a running instance treats `invite` as the first
account only, and the policy is shown by its tests. With mail, an address is verified before the first sign-in, and `/forgot-password` and
`/reset-password` exist; without it they, and the four routes behind them, answer 404. The `person` table (migration `0001_add_person`), made
with the account and, failing that, on its next signed-in page (`src/people/`). Browser tests now run a second instance with a fake mail server,
and go through confirming an address and resetting a password. **Left out:** invitations (3.3); `core_sub` and keeping a name in step with core
(2.2); the commit identity (2.5); deleting an account (2.4); passkeys and an authenticator app.

#### ✅ 2.2 — Sign-in through core

**Goal:** suite mode: everyone signs in through a Sovereign instance. **Design:** §13.1, §13.4. **Depends on:** 2.1.

**Technical:** the package's `./core` on the SDK's steps, as Shopper's; `/sign-in` and `/sign-up` redirect, keeping an invitation's address; the
error page that does not loop; both modes configured starts in suite mode and logs once; the hourly check; sign-out through core; the refresh
token in the SDK's `tokenStore`, sealed with the key ring; `core` added to the manifest against core's changelog; the fake Sovereign for tests.

**Accepts when:** a person signs in through the fake core with no second prompt when already signed in there, an instance with both set runs in
suite mode, and a failure at core shows its reason without a redirect.

**Done:** most of it was built with 2.1 and is now held by tests. `src/testing/core/world.ts` is the SDK's fake core (`@sovereignfs/sdk/testing`) with a
client for Plainwrite on it, and `makeAuth` takes it, so that `src/auth/sovereign.test.ts` signs a person in over real requests (their `sub`,
email and name are the account; the refresh token is kept in the SDK's store; a forged callback signs no one in; a failure at core's token endpoint
comes back to `/sign-in?error=sovereign` and no further). `sign-in-page.test.tsx` holds the page: with core the only way in it goes straight to core,
keeping where the person was going (an invitation's address too, and never an address of another site), shows each reason without sending the person
round again, and the config test holds that both set starts in suite mode and names what does nothing. The manifest's `core` floor, 0.126.0, is
the release that added the export request (core's changelog), and core is at 0.147.0.

#### ✅ 2.3 — Core's notices

**Goal:** back-channel logout and account deleted. **Design:** §13.3. **Depends on:** 2.2, 2.4.

**Technical:** `@sovereignfs/auth`'s `coreNotices`, a replayed `jti` refused after a restart, a bounded form and a rate limit; 404 where core is not
set.

**Accepts when:** each notice, sent twice, has its effect once, and a forged one is refused.

**Done:** `buildNotices` (`src/sovereign/notices.ts`) is the package's `coreNotices` behind `guards.ts`: a body over 16 KB is refused unread (413) and
no more than 300 notices a minute are taken, counted in the database (429 with when to try again). `notices.test.ts` runs it end to end against
the fake core: a logout ends every session of the person it names, or only the core session it names, and nobody else's, and drops their refresh
token; an account-deleted notice leaves nothing personal, a project of theirs with another member passes on and one alone is deleted, and core's
retry is answered 200; a replay is refused, even by a process that has just started; a notice wrong in any way (signature, audience, expiry,
type) ends and deletes nothing. The routes answer 404 where core is not set.

#### ✅ 2.4 — Deleting an account

**Goal:** an account leaves nothing of itself behind but its name on history. **Design:** §16. **Depends on:** 3.4, 4.2.

**Technical:** `People.deletePerson`, as Shopper's shape: tokens deleted; owned projects with other members passed to the longest-standing editor
(told, asked for a token if shared), others deleted through 3.4; drafts kept, marked by a former member; invitations revoked; better-auth's rows
removed; the `sub` link last. Reached from settings standalone (after the password) and from core's notice hosted.

**Accepts when:** a test seeding one row of every table finds nothing personal of the deleted account after, others' projects intact, and running
it twice changes nothing more.

**Done as:** `deleteAccount` (`src/sovereign/delete-account.ts`): the sessions end first; then, in one transaction of the app's store,
owned projects pass on with `transferOwnership` or are marked deleted (3.4), memberships, tokens and notices go, invitations are revoked and
the address taken off them, and the person keeps only their name; last, in one transaction of the sign-in's store, every row that names the
account, its link to core and the account itself. The account page asks for the password, sent as its sign-in value and checked with the
package's counted confirmation; core's notice runs the same routine. A test makes a row in every table of both stores and finds nothing
personal after, and fails for a table it does not seed. **Left out:** marking drafts "by a former member" (7.1 makes drafts, and they must be
handled here then); telling the new owner other than by a notice (8.1, 9.1); core's side of it with a fake Sovereign (2.2, 2.3).

#### ✅ 2.5 — Commit identity

**Goal:** the name and email a member's commits carry. **Design:** §11.5. **Depends on:** 2.1.

**Technical:** `person.commit_name`, `commit_email`; by default `<person-id>@users.noreply.<PLAINWRITE_URL's host>` (`DESIGN.md` §11.5); an email checked for shape only; the sign-in email
never used unless the person chooses it.

**Accepts when:** a new member has the default identity, can set their own, and the commit builder (7.4) reads it.

**Done as:** `commitIdentity` (`src/people/identity.ts`), pure, gives a person's name and address as a commit carries them: what they set in
`person.commit_name` and `commit_email`, and otherwise their name, cleaned of what git cannot carry, and
`<person-id>@users.noreply.<host>`, the host without its port. `/account` shows it and sets each part, with a button that puts the sign-in
address in the box, the only way it is ever used. The commit builder does not exist yet: that it reads the identity from this function is
7.4's to check. **Left out:** the rest of the account settings (8.x).
