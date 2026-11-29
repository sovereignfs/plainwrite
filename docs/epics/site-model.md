# Epic 5: The site's model

## Status

✅ Done (2026-11-28).

## Overview

What Plainwrite knows of a site: `plainwrite.json` in the repository, drafted from Astro's `content.config.ts`, which is read as text and never run.
The epic opens with the spike that settles every fact the design marks as to be confirmed, about Astro and about GitHub, before code depends on
them.

## Related

[`DESIGN.md`](../../DESIGN.md) §6, §10.3, §11.2, §11.5

## Tasks

#### ✅ 5.1 — Spike: Astro and GitHub, confirmed

**Goal:** a research note, `docs/research/0001-astro-and-github.md`, answering each question below from the current releases and real calls, with
the answers recorded as fixtures for the fake GitHub (1.9) and the parser (5.3). **Design:** §6.4, §10.3, §11.2, §11.5. **Depends on:** nothing.

**Technical:** build two or three real Astro sites (the official blog template, and one theme with images and MDX) on the current Astro release, and
use the sample site (`DESIGN.md` §22) for reading; what needs a write or a token waits for a sandbox repository. To confirm:

- **Astro:** where the content config lives in the current release, and whether an older location still needs reading; the `glob()` loader's
  `base` and `pattern`, and the entry id it makes; how `image()` and `reference()` appear in a schema; which Zod forms the official templates and
  popular themes use; how an image field's path must be written (relative to the entry) for Astro to optimise it.
- **GitHub, writing:** a Git Data API commit with `author` and `committer` both set, and how GitHub shows the pair; what happens when `committer` is
  left out; a non-forced ref update after the branch moved; the answers of branch protection (pull request required, signed commits required).
- **GitHub, tokens:** which fine-grained permissions each call needs; whether a fine-grained token can read check runs, statuses and deployments; a
  way to know a token may write without writing (else the unreferenced-blob check of §11.2); how expiry is reported; the rate limits as seen.
- **Hosts:** what Cloudflare, Netlify, Vercel and GitHub Pages report on a commit (statuses, checks, deployments), recorded as fixtures.
- **The media branch** (`DESIGN.md` §9): that the API makes a branch whose first commit has no parent, and that a commit on the site's branch may
  name a blob only the media branch holds. For each of those hosts, whether a push to a branch other than the site's builds it, and whether
  `[skip ci]` at the start of the commit message stops it; for Vercel, whether a `vercel.json` on the media branch itself stops it.

**Accepts when:** every question has an answer with its source and date, or is marked unconfirmed where it needs the sandbox, the design's "confirmed by the spike" lines are updated to say what was
found, and any answer that changes a decision is brought to the owner before the tasks that depend on it start.

**Done as** (2026-11-28): [research 0001](../research/0001-astro-and-github.md), from builds of the blog and Starlight templates on Astro
7.4.13, GitHub's and the hosts' documentation, and reading public commits; the configs and ids as fixtures (`src/testing/astro/`) and the
hosts' reports (`src/testing/github/host-reports.ts`); the fake GitHub now refuses a fine-grained token the check runs. The design's lines that
waited on the spike say what was found; three answers went to the owner, and were settled the same day (`DESIGN.md` §22). **Unconfirmed, waiting for the sandbox:**
how GitHub shows author and committer; a tree naming a blob only the media branch holds; branch protection's answers; the Workflows
permission; a check of write access; the expiry header's form; Cloudflare Pages' report; the media branch's own `vercel.json`.

#### ✅ 5.2 — `plainwrite.json`: its schema and loading

**Goal:** the file's format, its JSON Schema, and a pure loader that validates it. **Design:** §6.1, §6.2. **Depends on:** 5.1.

**Technical:** `src/site/schema.ts` (Zod, and the JSON Schema generated from it and served at `/schema/v1.json`, `DESIGN.md` §6); the field
types of §6.2 and their options; names settled here (`folder`, `pattern`, `create`, `summary`, `sort`, `media`, `site`); errors that name the path
in the file and say why; `version` checked, a newer one refused in words.

**Accepts when:** the example of §6.1 loads, each malformed case in a table of fixtures fails with its own message, and the served schema validates
the example in a stock JSON Schema validator.

**Done as:** `src/site/schema.ts`, the format in Zod 4, from which the JSON Schema (draft 2020-12) served at `/schema/v1.json` is made; and
`src/site/load.ts`, pure, which checks the version first, holds a file to the schema with every problem named by its place and in words, and
then checks what a schema cannot: names that are one of a kind, `summary`, `sort`, `reference` and filename placeholders that name what
exists, choices and their defaults, and limits on the file's size, depth and problems reported. Names were settled as §6.1 has them, with
`options` as texts, `of`, `collection` and `fields`. A test reads the example out of `DESIGN.md` and validates it with `ajv`. **Left out:**
reading the file from a repository (5.4).

#### ✅ 5.3 — Reading `content.config.ts` without running it

**Goal:** collections and fields from Astro's config, by parsing. **Design:** §6.4. **Depends on:** 5.1.

**Technical:** `src/astro/parse.ts`, pure: a TypeScript parser (chosen here; no evaluation, no `require`, no import of the repository's modules)
walking `defineCollection`, `glob()`, `z.*` chains, `image()` and `reference()`; everything it cannot follow reported with its line, never guessed;
the output is a draft of `plainwrite.json`'s collections. A test file whose evaluation would write a file is parsed and nothing is written.

**Accepts when:** the spike's real configs parse to the expected drafts, each unsupported form in a fixture table is reported with its line, and the
side-effect test passes.

**Done as:** `src/astro/parse.ts` and `syntax.ts`, pure, on `@babel/parser` (parsing only, and independent of the build's TypeScript). It reads
`export const collections`, `defineCollection` with `glob()` (and Starlight's `docsLoader()` and `docsSchema()`, `extend` included), schemas
written as objects or functions of `image` or the context, and the Zod calls of §6.2 with their options; names declared in the file are
followed. Anything else is a note with its line, collection and field, and is left out rather than guessed; a reference to a collection not
read is dropped and said. Size, depth and step limits; a syntax error says its line and quotes nothing. Tests hold the spike's configs, a
table of unreadable forms, a config whose evaluation would write a file and set a global, and that the module imports nothing that could run
code. **Left out:** finding the file in a repository, and two of them at once (5.4); `z.coerce` kinds beyond those listed.

#### ✅ 5.4 — Setting up a site

**Goal:** from a connected repository to a committed `plainwrite.json`. **Design:** §6.3, journey 1. **Depends on:** 5.2, 5.3, 4.4.

**Technical:** at connection, with no `plainwrite.json` on the branch: draft from `content.config.ts` (5.3), else from Markdown folders and shared
frontmatter keys; the owner's form over the draft; committed as a publish of one file (4.4). A `plainwrite.json` that fails its schema leaves the
project read only with the reasons. Later edits of the model in settings are commits of the file.

**Accepts when:** the official blog template, connected on the fake, is set up and editable in one pass, a repository with no Astro config gets a
draft from its folders, and a broken `plainwrite.json` makes the project read only without losing a draft.

**Done as:** `src/site/`: `model.ts` reads a project's site at its branch's head, as ready, unset or read only with reasons; it drafts a
model from the content config (`draft.ts`) and, where that gives no collection, from folders of Markdown and their shared frontmatter
(`folders.ts`, `yaml` 2.9.1; few folders and few files, since each is a request on the owner's token). `service.ts` shows it to members,
reading with the owner's token, and commits the file for the owner alone, against the blob the page showed, once more when the branch moved;
the statement that reads the token for it asks again that they are the owner. The project's page says which state the site is in; `/setup`
and `/model` are a form over the file's text, with the text itself. Parsed configs and loaded models are kept in `repo_cache` as `astro` and
`config`. A browser test runs journey 1 on the built server.
**Built on 4.4, which is not yet done:** its writes have met only the fake GitHub. **Not shown:** that a broken file loses no draft, since
drafts come with 7.1, which must keep them while the model is invalid. **Left out:** a form control for every option of a field (the text holds
them); adding a field or a collection from the form.

#### ✅ 5.5 — Drift between Astro and Plainwrite

**Goal:** the owner is told when the two disagree. **Design:** §6.5. **Depends on:** 5.3, 5.4.

**Technical:** at a new head, compare 5.3's output with the loaded config; collections and required fields missing from one side, and type
mismatches, as warnings on the project with a drafted fix; never applied by itself.

**Accepts when:** a required field added in `content.config.ts` shows a warning with a fix that, accepted, commits the change to `plainwrite.json`.

**Done as:** `src/site/drift.ts`, pure: collections and required fields on one side only, fields required in Astro and not in the model, and
fields of another kind, in groups too, each with the change that ends it, applied to the file's own text and indentation. Nothing is called
missing where the reader had a note that could hide it. The owner's view of a ready site compares at the branch's head, reading the config
again only when its file changed; the project's page lists the differences, and _Fix in plainwrite.json_ opens the model with that change
drafted, which the owner commits as any other. A browser test goes from the warning to its commit.
