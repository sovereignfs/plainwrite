# Epic 8: Screens

## Status

📋 Planned.

## Overview

The screens of `DESIGN.md` §14, in the suite's frame. Each task lands once the behaviour under it exists; until then earlier tasks test through
routes and plain pages.

## Related

[`DESIGN.md`](../../DESIGN.md) §14 · Shopper's `DESIGN.md` §16.2 (the frame) · `sovereign`'s `docs/design-system.md`

## Tasks

#### 📋 8.1 — The frame and home

**Goal:** `AppFrame` around every signed-in page, and the person's projects. **Design:** §14. **Depends on:** 3.1, 2.1.

**Technical:** `@sovereignfs/ui`'s `AppFrame`, `Header`, `AppSidebar`, `UserMenu`, the launcher in suite mode and the bell, as Shopper's; home's
project tiles with build state (once 4.5) and drafts' count; page titles.

**Accepts when:** home works at both widths, in light and dark, with a keyboard, and shows an empty state with _New project_.

#### 📋 8.2 — A project and a collection

**Goal:** the project's sidebar, its head's build state, and a collection's list. **Design:** §14. **Depends on:** 8.1, 6.1, 4.5, 7.3.

**Technical:** sidebar of collections, _Drafts_, _Media_, _History_, _Settings_; the list from `summary` and `sort`, draft marks, the filter, _New_;
the library page (7.3), where every member browses and editors and owners upload.

**Accepts when:** journey 2's first steps work in a browser on the fake GitHub.

#### 📋 8.3 — An entry

**Goal:** the field form and the body editor together. **Design:** §14. **Depends on:** 8.2, 6.4, 6.5, 6.6, 7.1, 7.3.

**Technical:** side by side on a desktop, stacked on a phone; _Publish_ or _Mark ready_ by role; _Discard draft_; the file's path and last commit;
save state shown.

**Accepts when:** journey 2 is written end to end on a phone width up to _Publish_.

#### 📋 8.4 — Publish, conflicts and history

**Goal:** the publish dialog, its progress, the conflict screen and the project's history. **Design:** §10, §14. **Depends on:** 8.3, 7.4, 7.5.

**Technical:** what will be committed, the message, progress, then build state; §10.2's screen; history of publishes with who, what, commit and
build state.

**Accepts when:** journeys 2 and 4 work in a browser, and a failed build shows in history.

#### 📋 8.5 — Project settings

**Goal:** the owner's settings. **Design:** §11.3, §12, §14. **Depends on:** 8.2, 4.3, 3.3, 3.4, 5.4.

**Technical:** repository and branch; the token (what may be shown of it), its check and replacement; **Share this token with members** and what it
means in words; the site's model as a form, each change committed; members, roles and invitations; hand-over; delete.

**Accepts when:** journeys 1, 3 and 5 work in a browser, and a contributor reaches none of these.

#### 📋 8.6 — Account settings

**Goal:** a person's own settings. **Design:** §14, §16. **Depends on:** 8.1, 2.5, 4.2.

**Technical:** name and email (read only in suite mode), commit identity, own tokens per project, sessions, export (9.2), deletion (2.4).

**Accepts when:** a member adds their own token to a project that is not shared and can then publish, and every item is reachable with a keyboard.
