# Epic 9: The suite and a person's data

## Status

📋 Planned.

## Overview

What core adds when Plainwrite is hosted, and a person's data leaving with them.

## Related

[`DESIGN.md`](../../DESIGN.md) §13.2, §16

## Tasks

#### 📋 9.1 — Core's bell, email and activity

**Goal:** notices and mail through core when hosted, Plainwrite's own otherwise. **Design:** §13.2. **Depends on:** 2.2, 7.6, 4.2.

**Technical:** as Shopper's `src/sovereign/`: `notifications:send`, `email:send` for accounts, `activity:write`; each call failing or refused
changes nothing but itself; the phase 1 notices of §13.2 (invitation, ready, failed build, token expiring or refused, sharing off).

**Accepts when:** each notice reaches the fake core hosted and Plainwrite's bell and mail alone, and core refusing a call leaves the notice in
Plainwrite's bell.

#### ✅ 9.2 — Export of an account

**Goal:** a person's data in one file. **Design:** §16. **Depends on:** 7.1, 2.5.

**Technical:** a JSON file (account, memberships, commit identity, drafts last written by the person); never a token, and no media, which are in
the repositories; a claimed job; core's export endpoint once the manifest asks for it.

**Accepts when:** an export holds what §16 lists, no token in any form, and a person with no drafts gets a file with their account alone.

**Done as:** `writeExportPart` (`src/sovereign/export.ts`) adds what the app keeps of the person to the export core asked for: one `account`
record (name, address, when it was made, and the commit identity beside it), one `membership` record per project (the project, its repository
once connected, the role, and when they joined), and one `draft` record for each draft the person last wrote, content included since a draft is
not in the repository yet; a kind with none gets no file at all. Every statement names the person, so nothing of anyone else can appear, and
tokens — the GitHub token and its seal, the sign-in's, an invitation's hash — are nowhere near it. `exportPart` (`src/sovereign/notices.ts`)
answers core's signed request with it, at the address the manifest declares (`/api/sovereign/export`). A test writes a real export and reads
it back with `@sovereignfs/export`, and fails if any token's bytes turn up in it. **Left out:** the claimed job of §16's self-service export
run standalone; core's endpoint answers this one, and the job waits for its screen.
