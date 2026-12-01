# Epic 13: Upstream, in `sovereign`

## Status

⏳ In progress: 13.1 and 13.2 are done and used; 13.3 is done; 13.4 is in `sovereign`.

## Overview

Work Plainwrite needs in `sovereign`, done there under its conventions. Recorded here because Plainwrite waits on it.

## Related

[`DESIGN.md`](../../DESIGN.md) §7.3, §7.4, §10.2, §14 · `sovereign`'s `docs/design-system.md`

## Tasks

#### ✅ 13.1 — A rich Markdown editor

**Goal:** a Markdown editor in `@sovereignfs/ui` with a rich view and a Markdown view of the same text, and a way to ask whether a text round-trips
through it unchanged. **Depends on:** nothing.

**Accepts when:** it has a story and a gallery entry in `sovereign`, its round-trip check is exported, and Plainwrite's entry screen uses it.

**Done:** `MarkdownEditor` (`@sovereignfs/ui/markdown-editor`) and `checkMarkdownRoundTrip` (`@sovereignfs/ui/markdown`) are in `@sovereignfs/ui`
0.110.0, published; Plainwrite takes that version and the editor's peer packages, and `src/editor/` uses them (6.5).

#### ✅ 13.2 — A source editor and a compare view

**Goal:** a code editor with Markdown and MDX highlighting, and a side-by-side compare with a three-way merge of text, in `@sovereignfs/ui`.
**Depends on:** nothing.

**Accepts when:** each has a story and a gallery entry in `sovereign`, and Plainwrite's MDX entries and conflict screen use them.

**Done:** `SourceEditor`, `CompareView`, `MergeView` and the pure `@sovereignfs/ui/text` (`diffLines`, `mergeText`, `resolveMerge`) are in
`@sovereignfs/ui` 0.110.0. The MDX entries use `SourceEditor` (6.6); the conflict screen uses `MergeView` (7.5).

#### ✅ 13.3 — Plainwrite's port in the guide

**Goal:** port 3008 recorded in `sovereign`'s building-an-app port table. **Depends on:** nothing.

**Accepts when:** the table lists Plainwrite.

**Done:** the table of `docs/building-an-app.md` has a Plainwrite column, 3008, and says the next free port is 3009 onward; committed to `sovereign`'s local `develop` on
2026-12-02, not pushed. Plainwrite's own files say 3008 as well (the manifest, the scripts, `.env.example`, Compose, the README and the test that holds them to it). The
port was 3012 until then. **Haven Web's design (2026-11-09) also claims 3008, so the two cannot run side by side until the owner moves Haven.**

#### 📋 13.4 — A key ring an instance can generate

**Goal:** a hosted app can follow the contract's key ring without its operator making the key by hand. **Depends on:** nothing.

**Technical:** to raise in `sovereign`: `env.md` §3 has new apps read `FIELD_ENCRYPTION_KEYS` (`id:key` entries), and `app-manifest.md` §2.5's
`generate` makes bare random bytes. Plainwrite reads `PLAINWRITE_ENCRYPTION_KEY` meanwhile (`DESIGN.md` §22).

**Accepts when:** an instance can generate a key ring, or the contract allows the single key, and Plainwrite follows it.
