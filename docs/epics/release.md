# Epic 10: Release 0.1.0

## Status

📋 Planned.

## Overview

From a working app to a published image hosted on an instance.

## Related

[`DESIGN.md`](../../DESIGN.md) §2 · `sovereign`'s `docs/releasing.md`

## Tasks

#### 📋 10.1 — Development seed and a demo site

**Goal:** `pnpm seed` gives a working Plainwrite on the fake GitHub, and a demo Astro site to try it with. **Design:** §3. **Depends on:** 7.4, 5.4.

**Technical:** accounts in each role, a shared and an unshared project, drafts (one ready, one in conflict), publishes with each build state; the
demo site is the official blog template with a committed `plainwrite.json`, in the fake and as a fixture.

**Accepts when:** every journey of §3 can be walked on the seed without a network.

#### 📋 10.2 — Documents

**Goal:** what an operator and a site owner need. **Design:** §11.2, §13. **Depends on:** 1.8, 5.2.

**Technical:** the README (running alone and hosted, every setting); a site owner's guide: making a fine-grained token, what sharing it means,
`plainwrite.json` field by field, branch protection.

**Accepts when:** someone new follows the guide from an Astro site to a published post, and every setting in `.env.example` is in the README.

#### 📋 10.3 — Security review of phase 1

**Goal:** a written review before the release. **Design:** §5.3. **Depends on:** 7.5, 8.5, 9.2, 2.3.

**Technical:** at its centre: tokens (storage, use, never leaving the server, sharing as access not role), the commit (only the change set's paths),
parsing a repository's files (no evaluation, parser limits on size and depth), media (kinds, names, serving), access (§5.2), invitations, sign-in
through core, deletion.

**Accepts when:** `docs/security/review-phase-1.md` is written, and every finding is fixed or accepted by the owner in it.

#### 📋 10.4 — Release 0.1.0

**Goal:** the image published. **Depends on:** 10.3, 10.2.

**Technical:** the suite's release promotion, amd64 and arm64 to `ghcr.io`, the changelog.

**Accepts when:** `ghcr.io/sovereignfs/plainwrite:0.1.0` runs each Compose setup.

#### 📋 10.5 — Hosting on an instance

**Goal:** Plainwrite on the live instance. **Depends on:** 10.4.

**Technical:** `sv app add plainwrite`; the app scopes granted; a real site connected.

**Accepts when:** a person of the instance signs in through core, connects a site, and publishes a post that the host builds.
