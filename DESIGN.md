# Plainwrite — design

**Status:** draft, written on 2026-11-28 from the owner's direction in planning. None of its features are built yet: the repository holds these
documents and the app the suite's template makes. Where this file and a contract Sovereign publishes disagree, the contract wins. §21 holds what still
waits on an answer, and §22 what has been decided and why.

[`ROADMAP.md`](ROADMAP.md) puts the work in order, [`docs/epics/`](docs/epics/README.md) holds each task's detail, and
[`docs/workstreams/0001-mvp.md`](docs/workstreams/0001-mvp.md) is the path to the MVP, leg by leg.

---

## 1. Purpose

Plainwrite is a content editor for static sites. You connect a site's GitHub repository, and the people writing for it get forms for each post's
fields and an editor for its text, instead of Markdown files and `git`. When someone presses **Publish**, Plainwrite makes one commit to the
repository, and the site's own host builds and deploys it as it always has. It is "headless" in the sense the term has for git-based CMSs: the
content stays plain files in the site's repository, Plainwrite holds nothing the site needs to build, and the site never calls Plainwrite.

It is an app of the Sovereign suite exactly as Tally, Shopper and Foundry are: a program of its own, which an instance can host, and which needs no
instance to run. **Astro comes first**; Jekyll and other generators follow (§19).

What it must not give up, whatever the convenience:

- **It works alone.** Every feature works on a Plainwrite with no Sovereign instance: its own accounts, its own mail, its own notices. An instance
  adds a single sign-in, a directory to find people in, and core's bell and email; no feature depends on it (§13).
- **The repository stays the site's.** Plainwrite adds one file, `plainwrite.json` (§6), and otherwise writes only the content and media files a
  person changed, and uploaded media to a branch of its own (§9). It never changes the site's code, its build or its dependencies, and a site that
  stops using Plainwrite loses nothing.
- **It never runs the site's code.** `content.config.ts` is read as text and parsed (§6.4); nothing of the repository is executed, installed or
  built on Plainwrite's server.
- **Nothing is overwritten silently.** A publish that would replace a change made elsewhere since the draft began stops and shows both (§10.2).
- **A file is kept as it was, except where it was edited.** Frontmatter keys Plainwrite does not know, their order and their comments, and a body
  the editor cannot hold faithfully, are written back unchanged (§7.2, §7.3).
- **Plainwrite never builds or deploys.** It shows what the host reports about the commit (§10.3).

## 2. Phases

| Phase     | What it delivers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1**     | **The MVP, 0.1.0.** On the web, responsive: sign-in, alone or through core; projects with members (owner, editor, contributor); a GitHub repository connected with a personal access token, shareable with the project's members; an Astro site's collections from `plainwrite.json`, drafted from `content.config.ts`; a form and a body editor for Markdown and MDX entries; drafts kept in Plainwrite; a media library in the repository; publishing as one commit, with conflicts shown; the host's build status and the site's link. Runs alone or hosted. |
| **2**     | Jekyll; GitLab and Forgejo; previews of drafts through a preview branch; data collections (JSON and YAML files); MDX components as blocks; review before publishing (§19).                                                                                                                                                                                                                                                                                                                                                                                      |
| **Later** | A GitHub App beside tokens; a content API; visual editing on the page; media outside the repository; scheduled publishing; more generators; end-to-end encryption of drafts; offline writing (§20).                                                                                                                                                                                                                                                                                                                                                             |

## 3. User journeys

1. **Asha connects her blog.** Asha signs up, makes a project "Field notes", and pastes a fine-grained GitHub token for her Astro blog's repository.
   Plainwrite checks it, reads the repository, finds `src/content.config.ts` with a `blog` collection, and shows a drafted `plainwrite.json`: the
   collection's folder, and its fields `title` (text), `pubDate` (date), `description` (text), `tags` (list of text) and `heroImage` (image). She
   renames a label and commits the file (§6.3).
2. **Asha writes.** She opens **Blog**, presses _New_, fills the form, writes the post and drops in two photos, which go into the project's library.
   Her work is saved as a draft as she types. The next day she opens it on her phone, finishes it and presses **Publish**. One commit lands on `main`
   with the post and both photos, and the project's page shows the host building it, then the live link (§10).
3. **Asha brings Ben.** She made the project with its token shared, and invites Ben as a contributor. Ben writes a post with no GitHub account at
   all; he picks pictures from the library, and can save drafts but not upload or publish. Asha sees his draft, reads it and publishes it. The
   commit's author is Ben and its committer `plainwrite_bot`, and Asha's token pushed it (§11.5).
4. **Someone edited on GitHub.** Asha fixes a typo in a post directly on GitHub while Ben's draft of the same post is open. When Ben's editor
   (another member, Chen) publishes, Plainwrite shows that the file changed since the draft began, with the two versions field by field and the body
   side by side. Chen takes the new typo fix and keeps Ben's paragraph, then publishes (§10.2).
5. **A project that is not shared.** Dana's agency project is not shared: every editor brings their own token, which pushes what they publish. A
   new editor without a token can draft, and is asked for one when they press _Publish_ (§11.4).

## 4. Terminology

The words people read. Code may use others; screens use these.

| Word             | Means                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| **project**      | One site in Plainwrite: its repository, its branch, its members and its settings (§12).                      |
| **site**         | What the repository builds. Plainwrite edits its content; it does not build it.                              |
| **collection**   | A folder of entries of one kind, with fields (§6). From Astro's content collections.                         |
| **entry**        | One file of a collection: a post, a page. Its fields and its body.                                           |
| **field**        | One named, typed value in an entry's frontmatter (§6.2).                                                     |
| **body**         | The Markdown or MDX after the frontmatter.                                                                   |
| **draft**        | Unpublished changes to an entry, kept in Plainwrite (§8).                                                    |
| **publish**      | Make one commit with one or more drafts (§10).                                                               |
| **media**        | An image or file an entry uses, committed into the repository (§9).                                          |
| **library**      | The project's media: on the site, or uploaded and not on it yet (§9).                                        |
| **GitHub token** | A personal access token that Plainwrite uses to read and write the repository (§11). Never "PAT" on screens. |
| **shared token** | The owner's token, when the owner lets members publish with it (§11.3).                                      |
| **member**       | A person in a project: owner, editor or contributor (§12).                                                   |

Not used on screens: "repo" (repository), "commit" except in history and errors ("published" is the action), "schema", "frontmatter" (fields),
"deploy" (Plainwrite does not deploy; the host does).

## 5. Architecture

```
          browser                                                server (one image, one process)
 ┌──────────────────────────────────────┐            ┌──────────────────────────────────────────────────────┐
 │ UI (React 19, @sovereignfs/ui)        │  pages,    │ Next.js: shell, routes, server actions                │
 │ collections, entries, the field form, │ ◀────────▶ │ @sovereignfs/auth (§13): accounts, alone or via core   │
 │ the body editor, publish, conflicts   │            │ projects, members, drafts, the media library          │
 └──────────────────────────────────────┘            │ site model: plainwrite.json, content.config.ts parser │
                                                      │ provider: GitHub (§11), behind one interface          │
                                                      │ jobs: mail, pruning, token expiry checks              │
                                                      └───┬───────────────┬──────────────┬───────────────────┘
                                                          │               │              │
                                         SQLite (sqld or a file)   GitHub's REST API   a Sovereign core,
                                         or PostgreSQL (§18)       (api.github.com)    if one is set
```

- **The repository is the source of truth for content; Plainwrite's database holds only what is not published yet** (drafts), who may do what, and
  tokens; media are in the repository from the moment they are uploaded (§9). Published content is always read from GitHub at a commit, never from a
  copy Plainwrite keeps as authoritative.
- **Reads are cached by commit.** A collection's listing, a file and `plainwrite.json` are cached under the commit (or blob) SHA they were read at,
  which never changes. Moving to a new head is one call (the branch's ref); everything under an unchanged SHA is reused. This keeps a project well
  inside GitHub's rate limits when many members share one token (§11.3).
- **One provider interface** (`src/provider/`): read a branch head, list a tree, read a file, write one commit of many files with an author,
  read a commit's statuses, checks and deployments. GitHub is the only implementation in phase 1; GitLab and Forgejo are phase 2 and need nothing
  above this interface to change.
- **What can be pure is pure:** parsing `content.config.ts`, validating `plainwrite.json`, reading and writing an entry's file (frontmatter and
  body), validating fields, building the change set of a publish, comparing a draft with a newer file. They take text and return values, and are
  tested without a database or a network.
- **Jobs run in the web process** on a timer, with `PLAINWRITE_WORKER=off` for all but one process when several share a database; every job claims
  its work in the database (Tally's shape).
- **Online only in phase 1.** The editor needs the server; text typed while the connection drops is kept in the browser until it is saved (§8).
- **No end-to-end encryption in phase 1** (§22). Drafts are stored as ordinary rows. GitHub tokens are secrets the server must use, so they are
  encrypted at rest with the server's key (§11.2); that is not end-to-end encryption and does not pretend to be.

### 5.1 Where things go

`app/` for routes, `src/` for everything else, tests beside the code. Copying from Shopper, Tally or Foundry is said in the task that copies.

| Path                                    | What                                                                                                        |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `app/`                                  | Routes and server actions                                                                                   |
| `src/db/`                               | Configuration, clients, schemas per dialect, migrations at start-up (§18) — **from the template / Shopper** |
| `src/auth/`                             | `@sovereignfs/auth`, the sign-up policy, the fake Sovereign for tests (§13) — **from Shopper**              |
| `src/access/`                           | Every page, route and operation with who may use it (§5.2)                                                  |
| `src/security/`                         | The page policy and the headers every response has (§5.2)                                                   |
| `src/projects/`                         | Projects, members, invitations, sharing (§12)                                                               |
| `src/provider/`                         | The provider interface and `github/`: reads, the commit, statuses, rate-limit handling (§11)                |
| `src/tokens/`                           | Storing, checking and choosing GitHub tokens (§11.2–§11.4)                                                  |
| `src/site/`                             | `plainwrite.json`: its schema, loading, validation (§6) — pure                                              |
| `src/astro/`                            | Reading `content.config.ts` without running it, and drafting a config from it (§6.4) — pure                 |
| `src/entries/`                          | Finding entries (through the provider); reading and writing an entry's file and field validation, pure (§7) |
| `src/drafts/`                           | Drafts (§8)                                                                                                 |
| `src/media/`                            | The library: uploading to the media branch, listing, references (§9)                                        |
| `src/publish/`                          | The change set, the commit, conflicts (§10)                                                                 |
| `src/sovereign/`                        | Core's notices, deletion, the bell, email, activity and directory calls (§13, §16) — **from Shopper**       |
| `src/jobs/`, `src/mail/`, `src/crypto/` | As Shopper's                                                                                                |
| `src/screens/`, `src/editor/`           | Screens; the body editor and the MDX source editor (§7.3, §7.4)                                             |
| `migrations/`, `deploy/`                | Generated SQL per dialect and store; the Compose setups                                                     |

### 5.2 Access

**Every page is sent with a Content-Security-Policy** with a nonce of its own, and nothing from another site — with one exception, in suite mode
and for images alone: a person's picture and the launcher's icons, which core's own origin serves (§13.2, §14). Every response is told not to be
sniffed, framed or to say where a link was followed from (`Referrer-Policy: same-origin`), and over https to keep to https. A route that changes
something checks `Origin`.

**The permission is in the statement.** Every row that belongs to a project is reached through membership of the project, in the same statement:
never checked first and then touched. **A refusal reads as not found.** `src/access/routes.ts` lists every page, route and operation with the role
it needs; a test calls each as a person who is not a member, and as a contributor where an editor is needed, and expects not found or refused.

### 5.3 Rules the code keeps

To be lifted into `AGENTS.md` ("Rules of an app") when the repository is made (task 1.1):

- **Every feature works with no Sovereign instance.** A call to core that fails or is refused changes nothing but that call.
- **Nothing of a connected repository is executed.** `content.config.ts` and every other file are read as text. A test plants a config whose
  evaluation would have a side effect and checks none happens.
- **Plainwrite writes only what an act names:** to the site's branch the paths a publish names (entries, the media they use, and
  `plainwrite.json` when the owner commits it); to the media branch the one file an upload names. A test checks the tree of every commit against
  its change set.
- **No publish replaces a file whose blob changed since its draft began** without the person choosing so on the conflict screen (§10.2).
- **A file is written back byte for byte except where it was edited** (§7.2). A round-trip test runs over a corpus of real Astro entries.
- **A GitHub token is never sent to the browser, never logged, and never shown back** after it is saved. It is stored through `src/crypto/` and
  used only by `src/provider/`.
- **Every write to GitHub, an upload included, is the act of a member allowed to publish** (§12), decided in `src/access/` before `src/tokens/`
  chooses a token.
- **Logs hold no entry content, field value, file path's text, token or email:** a project id, an entry id, a kind of failure, a status and a
  duration.
- **A job claims its work in the database** and is safe to run twice and from two processes.
- **The database has three forms and two dialects,** migrations generated, never written by hand; standard SQL with values bound.
- **The port is 3008 everywhere; settings carry `PLAINWRITE_`;** the design system is `@sovereignfs/ui`, and reusable UI is built there first.

## 6. The site's model: `plainwrite.json`

### 6.1 The file

`plainwrite.json` at the root of the repository says which collections Plainwrite edits and how. **It is the source of truth** for Plainwrite:
what it does not declare is not edited. It is versioned with the site, so a change to the model is a commit like any other, and it is published
with a JSON Schema (`$schema`) so that an editor can check it.

```json
{
  "$schema": "https://<your-plainwrite>/schema/v1.json",
  "version": 1,
  "engine": "astro",
  "branch": "main",
  "site": { "url": "https://asha.example.com" },
  "media": { "folder": "src/assets", "reference": "relative" },
  "collections": [
    {
      "name": "blog",
      "label": "Blog",
      "folder": "src/content/blog",
      "pattern": "**/*.{md,mdx}",
      "create": { "format": "md", "filename": "{slug}" },
      "fields": [
        { "name": "title", "label": "Title", "type": "text", "required": true },
        { "name": "description", "type": "text", "multiline": true },
        { "name": "pubDate", "label": "Published", "type": "date", "required": true },
        { "name": "updatedDate", "type": "date" },
        { "name": "tags", "type": "list", "of": "text" },
        { "name": "heroImage", "type": "image" },
        { "name": "draft", "type": "boolean", "default": false }
      ],
      "summary": ["title", "pubDate"],
      "sort": { "field": "pubDate", "order": "desc" }
    }
  ]
}
```

- **`branch`** is the one branch Plainwrite reads and publishes to. One per project in phase 1.
- **`folder` and `pattern`** say which files are a collection's entries. They are matched against the repository's tree, never the disk.
- **`create`** says what a new entry is: `md` or `mdx`, and its file name from a template of `{slug}`, `{yyyy}`, `{mm}`, `{dd}` and fields.
- **`summary` and `sort`** say how the collection's list is shown.
- **`site.url`** is where the site is, when the host does not report it (§10.3).
- **The format is held to strictly:** a key it does not have is refused, with the place in the file and why. A collection's `name` and a
  field's are letters, digits, `_` and `-`; names are one of a kind where they are listed; `summary`, `sort`, a `reference` and a filename's
  placeholders must name what exists; a folder never leaves the repository; and a file with a newer `version` is refused as that. The JSON
  Schema made from the same definition is served at `/schema/v1.json`.

### 6.2 Field types

| Type        | In the form                              | In the file                                       | From Zod (§6.4)                      |
| ----------- | ---------------------------------------- | ------------------------------------------------- | ------------------------------------ |
| `text`      | A line, or an area with `multiline`      | A string                                          | `z.string()`                         |
| `number`    | A number, with `min`, `max`, `step`      | A number                                          | `z.number()`, `z.coerce.number()`    |
| `boolean`   | A switch                                 | `true` / `false`                                  | `z.boolean()`                        |
| `date`      | A date, or a date and time with `time`   | An ISO date or date-time, as the file already has | `z.date()`, `z.coerce.date()`        |
| `select`    | A choice, or several with `multiple`     | A string, or a list                               | `z.enum([...])`, a union of literals |
| `list`      | A list of `text`, `number` or `select`   | A YAML list                                       | `z.array(...)`                       |
| `image`     | A picker and an upload (§9)              | A path to the file                                | `image()` from the schema's context  |
| `reference` | A choice of another collection's entries | The entry's id                                    | `reference('<collection>')`          |
| `object`    | A group of fields                        | A YAML mapping                                    | `z.object({...})`                    |

Every type takes `name`, `label`, `help`, `required` and `default`. A field marked `hidden` is kept and not shown. The options besides:
`multiline` (text); `min`, `max`, `step` (number); `time` (date); `options`, a list of texts, and `multiple` (select); `of`, and `options` for a
list of `select` (list); `collection` (reference); `fields` (object). Validation runs in the form and
again on publish, from the same pure code (`src/entries/validate.ts`).

What Astro does with these (research 0001 §2), which Plainwrite holds to: an `image` field read from `image()` takes a path relative to the
entry whatever `media.reference` says, since a public path fails the site's build (a `public` reference is for text fields and the body); a
`reference` to an entry that is not there does **not** fail a build, so validation catches it; and a date Plainwrite writes is ISO, since Astro
reads any other date string in the build machine's local time. A date it did not edit is left as it is.

### 6.3 Where it comes from

- **When a project is connected** and the branch has no `plainwrite.json`, Plainwrite drafts one: from `content.config.ts` if there is one (§6.4),
  otherwise from the folders of Markdown files it finds and the frontmatter keys their entries share. The owner sees it as a form (collections,
  their fields, labels, order), changes what they like, and **commits it** (a publish of one file, §10). Until it is committed, nothing is editable.
- **Afterwards,** the owner edits the model in Plainwrite's settings, each change a commit of `plainwrite.json`, or anyone edits the file in the
  repository; Plainwrite reads it at each new head.
- **The form has the file beside it:** the text shown is what is committed, the form reads and writes it, and what the form has no control for is
  written in the text. A commit is made against the file the page showed: where it has changed meanwhile, nothing is written. Only the owner
  commits it, and the commit changes that one file. A file naming another branch than the project's is not used.
- **A `plainwrite.json` that fails its schema** leaves the project read only, with the reasons, until it is fixed. A draft is never lost to it.

### 6.4 Reading `content.config.ts`

**Parsed, never run.** `src/astro/` parses the file with a TypeScript parser (Babel's, which only parses) and walks the syntax tree for the
shapes Astro's guide uses, within limits on the file's size, the depth followed and the expressions read:

- `defineCollection({ loader: glob({ base, pattern }), schema: z.object({...}) })`, and `schema: ({ image }) => z.object({...})`; `pattern` a
  string or a list in which `!` excludes; `z` from `astro/zod`, `astro:content`, `astro:schema` or `zod`; a name declared in the same file is
  followed to what it is;
- the `collections` export, its keys being the collections' names;
- the Zod calls of §6.2, with `.optional()` (or `z.optional(x)`), `.default()`, `.nullable()`, `.min()` and `.max()` read as field options.

What it cannot see statically (a schema built in another module, a computed `base`, a custom loader, `.refine()`, `.transform()`, a spread) is
**reported, not guessed**: the drafted field or collection is marked "declare this in `plainwrite.json`", and the owner fills it. The file is `src/content.config.ts` (`.js`, `.mjs` and `.mts` too); only that location is read, so a site on an Astro old enough for `src/content/config.ts` is set up from its folders (§6.3). Starlight's
`docsLoader()` and `docsSchema()` are known by name: the loader's folder and pattern, and the fields people write (`title`, `description`,
`draft`, `sidebar`), the rest left as it is. An entry's id is
Astro's: its `slug`, else its path under the collection's base, slugged, without the extension or a trailing `/index` (research 0001 §2).

### 6.5 Drift

At each new head, Plainwrite parses `content.config.ts` again and compares it with `plainwrite.json`. A collection or a required field that one has
and the other has not, and a field of another kind in each, is shown to the owner as a warning on the project ("`blog.author` is required in
Astro and not in Plainwrite"), with a _Fix in plainwrite.json_ that drafts the change for the owner to commit. It is never applied by itself:
`plainwrite.json` wins (§22). What the reader could not see in the config is never called missing.

## 7. Entries

### 7.1 Finding entries

A collection's entries are the files of the branch's tree under its `folder` matching its `pattern` and ending in `.md` or `.mdx`. The pattern is
matched as Astro's `glob()` matches it, by the same library (tinyglobby): `!` leaves out a file and everything under a folder it names, and a name
beginning with a dot is matched only where the pattern says the dot. A content collection of Astro 7.4 reads no other Markdown extension, so a
`.markdown` file that Starlight's pattern names is no entry; Markdoc's `.mdoc` is not edited.

An entry's **id** is the one Astro's `glob()` gives it: the frontmatter's `slug`, as written, where it has one; otherwise its path relative to the
folder without its extension, each folder and name slugged as GitHub does it, and without a trailing `/index` (research 0001 §2). Two files may so
have one id, of which Astro keeps one: both are listed, and said to share it. Plainwrite names an entry by its path.

The tree is read once per head (one recursive tree call). A collection's list reads each of its files once, for the `slug` and for the fields it
shows (`summary`) and is ordered by (`sort`), and keeps what it read under the blob SHA, so that a file that has not changed is not read again. A
file whose frontmatter cannot be read (TOML among it), or larger than 5 MB, is listed under its path's id, with why. The list's filter looks
through what has been read: ids, file names and the fields shown.

GitHub truncates a recursive tree past its limits; a truncated answer is read again folder by folder for the collections' folders only.
Symbolic links and submodules are neither entries nor media, and are never followed.

### 7.2 The file: fields and body

An entry is a file of YAML frontmatter between `---` lines, then the body. **Reading and writing are pure and faithful:**

- The frontmatter is parsed with a YAML library that keeps the document: key order, comments, quoting and keys Plainwrite does not know. An edit
  changes the nodes of the fields that changed and nothing else.
- A date is written in the form the file already used for that field (a date, a date-time, its offset), or in the collection's form for a new one.
- The body is kept as bytes unless the body itself was edited.
- Line endings, a final newline and a BOM are kept.

A round-trip test reads and writes, unedited, a corpus of entries from public Astro sites and themes, and expects every byte back (task 6.2).

### 7.3 The body editor

A **rich editor for Markdown** from `@sovereignfs/ui` (built there first, epic 13), with headings, emphasis, links, lists, quotes, code, images,
tables and horizontal rules, and a **Markdown view** of the same text that can be switched to at any time.

**An entry the rich editor cannot hold without changing it** opens in the Markdown view. On opening, the body is parsed and serialised by the editor;
if the result differs from the body as it is (raw HTML, footnotes, unusual list markers, reference links), the rich view is offered read only with
the reason, and editing happens in the Markdown view. The person never loses bytes they did not touch.

### 7.4 MDX

An `.mdx` entry has the same field form and opens its body in **the source editor** (MDX syntax highlighted, no rich view). Components are written
as text. Components as insertable blocks are phase 2 (§19).

### 7.5 New, renamed and deleted entries

- **New:** a draft with no file yet. Its path comes from `create.filename` when it is first published; a path that exists by then is a conflict
  (§10.2).
- **Rename:** changing an entry's file name (or a field its file name is made from) is a draft of a move; it publishes as removing the old path and
  adding the new one, in the same commit.
- **Delete:** a draft of a deletion, published like any other. An entry's media that no other entry uses is offered for removal from the site's branch
  with it.

## 8. Drafts

- **A draft is the project's, not a person's:** one draft per entry at a time, which every member who may edit sees and continues, with who changed
  it last and when.
- **What a draft holds:** the entry's path (or none, for a new one), the fields and body as they will be written, the **base blob SHA** of the file
  when the draft began (none for a new entry), who made it and who changed it. The media it uses are found from its references when it is published
  (§9).
- **Saving** is automatic, a few seconds after typing stops, and on leaving. Each save carries the draft's version; a save on top of a newer
  version (two members typing at once) is refused, and the editor shows the newer one beside the person's unsaved text. Text typed while offline is
  kept in the browser until a save succeeds.
- **Ready for review:** a contributor can mark a draft ready, which tells the project's editors (§13.2). It is a flag on the draft, not a workflow.
- **Discard** deletes a draft; what was uploaded for it stays in the library.
- **A published draft is deleted** once its commit is on the branch. Drafts untouched for a long time are kept; nothing expires by itself.

## 9. Media

A project's **library** is its media: the files under `media.folder` on the site's branch, and those uploaded and not on it yet.

- **Who:** every member sees the library and uses its files in entries; **editors and owners upload,** from the library or from an entry.
- **An upload is committed at once, to a branch of its own,** `plainwrite/media`, never to the site's branch. It changes nothing on the site and
  asks for no build, and protection of the site's branch does not stop it. Plainwrite begins the branch at the first upload, sharing no history
  with the site's: it holds only uploaded files, each at the path it will have on the site. Each upload is one commit of one file, its message
  starting with `[skip ci]`, its author the uploader (§11.5) and its token chosen as for a publish (§11.4).
- **Where a file goes:** `<folder>/<collection>/<entry>/<name>` from an entry that has a file name, `<folder>/<name>` otherwise, unless the
  collection says otherwise. A name taken on either branch is given a number.
- **Publishing brings a file to the site.** A publish includes, in its one commit, each file its entries refer to (in a field, in the body, or in
  an MDX import) that is on the media branch and not yet on the site's, at the same path, naming the file GitHub already holds rather than sending it again (unconfirmed until the sandbox: research 0001 §3.1). A different file already at that path is a conflict (§10.2); a path found on neither branch fails
  validation.
- **The reference written into the entry** depends on `media.reference`: `relative` (a path from the entry's file, which Astro's `image()` needs to
  optimise the image) or `public` (an absolute path under `public/`, for sites that serve images as they are). The site's choice, set in the config,
  defaulting to `relative` when the media folder is under `src/`. A relative reference depends on the entry's own path, which a new entry lacks until
  it is published and a rename changes: publishing writes each one from the entry's final path.
- **Showing media:** files are read through the provider, from whichever branch holds them, and served to the browser by Plainwrite, so a private
  repository's images show without a link to GitHub. The live site has an upload only once a publish that uses it has been built.
- **Hosts that build other branches:** `[skip ci]` at the start of the message stops Cloudflare and GitHub Actions, and Netlify builds no other
  branch unless set to; **Vercel builds every push and documents no marker,** so its owner turns the branch off, which the screens say
  (research 0001 §3.4).
- **Limits:** a file is at most 10 MB in phase 1, images are checked to be images by their bytes, and names are made safe (lower case, no spaces,
  no path parts). The kinds allowed are set per project, images by default.
- **Phase 1 only adds to the library.**

## 10. Publishing

### 10.1 The commit

**Publish makes one commit** on the project's branch with one or more drafts: their entries' files, their media, their removals. Through GitHub's Git
Data API:

1. read the branch's head commit and its tree;
2. check every draft's base blob SHA against the head's tree (§10.2);
3. create a blob per new or changed file (a file from the library is named by the blob the media branch holds, §9);
4. create a tree on the head's tree with those blobs and the removals;
5. create a commit with the head as its parent, the **author** and **committer** of §11.5, and a message ("Publish: <title>", or "Publish 3 entries"
   with their titles in the body);
6. move the branch to it **without forcing** it. If the branch moved meanwhile, go back to step 1 once; if any of the drafts' files changed in the
   commits that arrived, that is a conflict.

**Nothing is ever written under `.git` or `.github`,** whatever asks: a workflow written there would run with the repository's secrets.

A publish is all or nothing: a failure at any step leaves the branch as it was and every draft as it was. The publish is recorded (`publish` row)
with its commit, who published, and what it held. Its drafts are then deleted.

- **Branch protection** that refuses a direct push (pull requests required, signed commits required) fails step 6 with GitHub's reason, which the
  person is shown in words: the project cannot publish to this branch in phase 1. Publishing by pull request is phase 2 (§19).
- **Who may publish:** owners and editors (§12). A contributor's draft is published by one of them.
- **Several drafts at once:** the collection's list and the project's _Drafts_ page can publish a chosen set together.

### 10.2 Conflicts

A draft's file **has changed** when the head's blob SHA for its path is not its base SHA (or, for a new entry, the path now exists; for a deletion,
the file changed or went). Publish stops before writing anything and opens the **conflict screen** for each such draft:

- **Fields side by side:** the draft's value, the file's new value, and the value when the draft began, for each field that differs. The person
  picks one per field, or types.
- **The body:** a three-way merge of the base, the draft and the new file; hunks that merge cleanly are applied, and those that do not are shown
  side by side to choose or edit.
- **A file that was deleted** on the branch: keep the draft (recreate the file) or discard it.
- **A library file whose path now holds another file** on the site's branch: keep the site's, or replace it with the library's.

Resolving moves the draft's base to the new SHA, and publishing can go on. Nothing is written until every conflict is resolved. The comparison is
pure (`src/publish/compare.ts`) and tested with hand-made cases.

### 10.3 After publishing: the host's build

Plainwrite reads what GitHub knows about the commit, through the provider: **commit statuses, check runs and deployments** (with their newest
status). Each host that builds from GitHub (Cloudflare, Netlify, Vercel, GitHub Pages' workflow) reports one or more of these. The project's page
shows the head commit as **building**, **live** or **failed**, with the address a deployment reports, or `site.url`. Nothing reported is "no
build reported", not an error.

**A fine-grained token cannot read check runs** (research 0001 §3.2). Statuses and deployments are enough for Vercel and GitHub Pages, and for
Netlify's pull requests (its main branch's report is unconfirmed). Cloudflare's builds report check runs alone: where only a fine-grained token
reads and nothing is reported, Plainwrite says that this host's build status needs a classic token, and links to the commit on GitHub. Status is read when the page is open, and after a publish every few seconds for a few minutes, then stops.

## 11. GitHub access

### 11.1 The provider

`src/provider/github/` speaks GitHub's REST API with a token. It handles rate limits (it reads the remaining count, slows before the limit, and says
when to try again), conditional requests (`ETag`), and GitHub's errors, which it turns into a few kinds the screens put in words: no access, not
found, branch protected, rate limited, GitHub unavailable. It is the only code that holds a token in memory.

### 11.2 Tokens

- **A GitHub token is a personal access token.** Fine-grained tokens are recommended and the screens say how to make one: the one repository, with
  **Contents: read and write** and **Metadata: read**, plus **Commit statuses: read** and **Deployments: read** for build status. Classic tokens with `repo` are accepted, with a note that they reach every repository of the account.
- **Checked when saved:** the token's account, that it reaches the repository and its branch, and that it may write to it. No way to check write access without writing is documented (research 0001 §3.2), so the check makes an unreferenced blob, which
  changes no branch, and the screen says so. A token that cannot read build reports is accepted with a warning. The person's role and a limit of
  tries come before any call to GitHub.
- **Stored encrypted** with the server's key ring (`src/crypto/`, `PLAINWRITE_ENCRYPTION_KEY`, rotated with `PLAINWRITE_ENCRYPTION_KEY_PREVIOUS`; a key an instance can generate, where the
  contract's key ring cannot be: epic 13), each token bound to its row, never shown back: the
  screen shows its account, its kind, its last four characters, when it was last used, and when it expires if GitHub says. While a previous key is
  set, a job seals every token anew under the current one.
- **Expiry:** the end GitHub reports in the `github-authentication-token-expiration` header (its exact form unconfirmed) is kept when the token is
  saved and whenever it is used, and a job tells the token's owner 7 days and 1 day before, each once. A token GitHub refuses when used is marked
  as not working, and its owner is told.
- **A token is a person's, for a project.** A member's token is stored for that project and used only for it.
- **Connecting a project** is its owner saving a token with a repository and a branch: first as the project is made, on its repository's default
  branch, and later in its settings, where the branch may be named. A project is made only once GitHub has accepted the token, so one refused
  leaves nothing behind. **Naming another repository later drops every member's token** and what was read of the old one: nobody gave a token for
  the new one.

### 11.3 Sharing the owner's token

When the owner gives the token that connects the repository, as the project is made, they choose whether **the project's token is shared**: the
new project's dialog asks, with the box ticked, so that whoever they invite to publish can do so at once.

- **Shared:** members who may publish (editors, and owners) publish with the owner's token. They never need a GitHub account or a token of their
  own.
- **Not shared:** every member who publishes brings their own token (§11.2), checked against the same repository.

The owner can change this at any time in the settings; turning sharing off takes effect on the next publish, and members without a token of their
own are told they now need one. Replacing the token for the same repository keeps the choice; it is off again when the project is pointed at
another repository. **Sharing lends GitHub access, never a role:** who may publish is still §12's. **Nor does it show the token:** a member who
publishes with it is never sent it, nor anything of it; only its owner sees its account, kind and last four characters (§11.2).

**Reads** (listing entries, reading files, reading `plainwrite.json` and build status) use the owner's token in either case, so a member without a
token can still draft.

### 11.4 Whose token is used

| Project    | The member has a token of their own | Publishes with             |
| ---------- | ----------------------------------- | -------------------------- |
| Shared     | No                                  | The owner's                |
| Shared     | Yes                                 | Their own                  |
| Not shared | Yes                                 | Their own                  |
| Not shared | No                                  | Nothing: asked for a token |

A token GitHub has refused, or whose end has passed, counts as none: a member whose own has stopped working publishes with a shared one, and is
told of theirs. The token is chosen by `src/tokens/` after `src/access/` has allowed the publish, and the publish row records whose token was used.

### 11.5 Who a commit says made it

GitHub records an author and a committer for a commit, and the Git Data API lets Plainwrite set both:

- **Author:** the member who published (or, for a contributor's draft, its last writer). Their **commit identity** is a name and an email they set
  in their settings: by default their name in Plainwrite and a no-reply address made from their account,
  `<person-id>@users.noreply.<PLAINWRITE_URL's host>` (the host without its port). Their sign-in email is used only if they choose it. A member who wants GitHub to link the
  commit to their profile sets their GitHub email or GitHub's no-reply address for them.
- **Committer:** Plainwrite itself, as **`plainwrite_bot`**, with an address of Plainwrite's that reaches nobody and that no GitHub account holds,
  `plainwrite_bot@users.noreply.<PLAINWRITE_URL's host>`, whoever's token pushes the commit: the owner's shared one, or a member's own. A shared
  token's owner is not named on commits they did not write.

So history says who wrote each change, and that Plainwrite made the commit; whose token pushed it is kept in the project's history in Plainwrite
(the publish's row, §14). Without a committer GitHub would take the author's, so it is always set; how GitHub shows the pair is unconfirmed
until the sandbox (research 0001 §4).

## 12. Projects, members and roles

- **A project** is one repository and branch. It has a name (one line, 80 characters at most), a description if its owner gives one (one line,
  160 characters at most), its repository (`owner/name`), its branch, whether its token is shared, its members, and its drafts. A person may own
  many.
- **Roles:**

  | Role            | May                                                                                                                         |
  | --------------- | --------------------------------------------------------------------------------------------------------------------------- |
  | **owner**       | Everything: connect the repository and its token, sharing, `plainwrite.json`, members, delete the project; edit and publish |
  | **editor**      | Edit and publish entries; upload media; mark and review drafts                                                              |
  | **contributor** | Make and edit drafts, use media from the library, mark a draft ready; **not** upload, publish or discard others' drafts     |

- **One owner** at a time. Handing ownership to another member makes the one who had it an editor, and tells the new owner, asking for a token
  when they have none that works: the project is read with the owner's, so until they give one nothing is read or published. If the token was
  shared (the shared token is always the owner's), the old owner's is removed, and sharing stays on only while the new owner has no token yet, so
  that no token given for its holder's own use is lent to others unasked.
- **Invitations** by email or, when hosted, from core's directory, with a role; a link that is claimed once (as Shopper's, §13.2). The owner
  gives an address and a role; the link is shown once to send by hand, and mailed to the address where there is mail. It is a random token of
  which only the hash is stored, works for 14 days and for one acceptance, and the owner can revoke it; a project has at most 20 waiting.
  `/invite/<token>` says who invited and nothing else, one page for every link that does not work. **Whoever holds the link can accept it,**
  whatever address it was sent to, once signed in (making an account by it is narrower, §13.1).
- **Leaving and removal:** a member's drafts stay with the project. A removed member's token for the project is deleted. So is the token of a
  member made a contributor, who may no longer publish: made an editor again, they give one anew.
- **Deleting a project** deletes its drafts, tokens, members and history in Plainwrite, after its name is typed: its members, invitations and
  tokens at once, the rest by a job. The repository is not touched: `plainwrite.json` and the media branch stay in it.

## 13. Sign-in, accounts and core

### 13.1 Sign-in

**As Shopper's §15.1, which is the suite's current model.** On `@sovereignfs/auth`: better-auth on the package's preset in a store of its own
(`plainwrite_auth`). **An instance signs people in one way, never both:**

| Mode                                         | Who signs in, and how                                                                                                        |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Suite mode** (`PLAINWRITE_CORE_*` are set) | Everyone, through core: the package's `./core` on the SDK's steps (PKCE, matched by `sub`)                                   |
| **Standalone mode** (no core)                | Everyone, with Plainwrite's own accounts (`PLAINWRITE_AUTH_LOCAL=true`): a password; passkeys and an authenticator app later |

- **In suite mode `/sign-in` and `/sign-up` show nothing:** someone with a session goes on; anyone else straight to core's sign-in, keeping an
  invitation's address through the round trip. A failure at core shows its reason and _Try again_, never a redirect loop.
- **Standalone, the forms are the design system's** (`SignInForm`, `SignUpForm` and the reset pair). Email is verified and passwords reset only with
  mail set up: then a new account is signed in by the link sent to it, and without mail the reset pages and the routes behind both answer 404. The
  server never receives a password: the package's pages derive a sign-in value in the browser (`auth.md` §4). With no end-to-end encryption,
  Plainwrite derives no key from it.
- **Both configured** starts in suite mode and logs, once at start-up, which setting to remove.
- A session from core is checked against it every hour; signing out goes through core's sign-out.
- **Who may sign up** standalone is `PLAINWRITE_AUTH_SIGNUP`: `open`, `closed` (the first account only) or `invite` (the first account, then
  invitation holders). Unset, it is `closed`, as the contract has it; Plainwrite's own setups set `invite`. Signing in through core always gets
  an account. **Under `invite` a link makes an account only for the address its invitation was sent to,** so that a link passed on makes none
  of its own; making the account does not use the link up, joining its project does.
- **Making an account** makes its person (name and email, kept in step with core in suite mode) and nothing else; there is no project until one is
  made or an invitation is claimed. A person that could not be made then is made on the account's next signed-in page; the sign-up never fails for
  it.

### 13.2 Core's services

| What                     | Hosted                                                         | Alone                              |
| ------------------------ | -------------------------------------------------------------- | ---------------------------------- |
| Sign-in                  | Core only (suite mode)                                         | Local accounts                     |
| Finding people to invite | An email address, and core's directory by name                 | An email address                   |
| Notices                  | Plainwrite's bell, and core's bell (`notifications:send`)      | Plainwrite's bell                  |
| The apps to open         | Core's list, in the header's launcher                          | Nothing                            |
| Email                    | Core's (`email:send`) for accounts; Plainwrite's for addresses | Plainwrite's (`PLAINWRITE_SMTP_*`) |
| Export, account deleted  | A line on the person's activity page (`activity:write`)        | Nothing                            |

Notices in phase 1: an invitation; a draft marked ready (to editors); a publish that failed to build (to whoever published); a token expiring or
refused (to its owner); sharing turned off (to members without a token).

### 13.3 Core's notices

Back-channel logout and account deleted, as Shopper's §15.2: `@sovereignfs/auth`'s `coreNotices`, a replayed `jti` refused, deletion answered
`200` only once done.

### 13.4 The manifest

```json
{
  "manifest": 5,
  "prefix": "plainwrite",
  "name": "Plainwrite",
  "description": "Write for your static site in forms and a friendly editor; publish straight to its GitHub repository",
  "icon": "/pwa-icon/192",
  "port": 3008,
  "health": "/api/health",
  "launch": "/",
  "signIn": {
    "redirect": ["/api/auth/callback/sovereign"],
    "postLogout": ["/sign-in"],
    "backChannel": "/api/sovereign/backchannel-logout",
    "accountDeleted": "/api/sovereign/account-deleted",
    "export": "/api/sovereign/export",
    "scopes": ["openid", "profile", "email", "offline_access", "directory"]
  },
  "database": true,
  "generate": ["PLAINWRITE_AUTH_SECRET", { "name": "PLAINWRITE_ENCRYPTION_KEY", "bytes": 32 }],
  "core": ">=0.126.0 <1.0.0"
}
```

This is the template's manifest with Plainwrite's name, description and the `directory` scope, and with `database` asking for session
connections, since the sign-in's tables are reached through a schema's `search_path` (§18.1). Plainwrite keeps no files of its own (§9) and sends
no push notifications, so it declares no `data` path and no `storage`. The instance generates both secrets, the second the 32-byte key that
tokens are sealed under (§11.2). The `core` range is the template's; task 2.2 checks it against core's changelog.

## 14. Interface

The suite's frame (`@sovereignfs/ui`'s `AppFrame`, as Shopper's §16.2): header with the launcher (suite mode), the bell and the avatar; a sidebar;
the content. A page that is for no one in particular — an address with nothing at it — is drawn in the app's own `PlainFrame`: the wordmark and the
page, with no sidebar, no bell and no menu, there being no person to give them to. Each of the two is the shell root (`#sv-app-shell`) that the design
system's overlays portal into, and publishes the height the header is, which is what a dialog, a drawer or a toast stops below; a page outside a frame
is a page they land on top of. In either frame a page's body is the frame's `Page`: the design system's container at the width core's launcher has,
up to 1200px with its gutter, so that every page is as wide as the next and as wide as core's. The header's brand is the app's wordmark, `plainwrite.`: the suite's pattern (`shopper.`, `ledger.`), the name in lower case with a
dot after it, in the design system's own face at its heaviest and drawn close, so that it reads as a mark and not as a title.

The proper name, `Plainwrite`, is what a screen reader is given in its place, what the manifest, core and GitHub are told, and what a page title
ends with — `%s · Plainwrite`. A page whose name is only known once its data is read says the app's name alone, until that name is read for the title
too, and so does the home, which sits in the root segment, where a page takes the layout's title and not its template. The name is written once, in
`src/brand.ts`, and held to that by `src/brand.test.ts`.

The avatar is the person's picture where core has one, and their initials where it does not, which is every account of a Plainwrite that runs alone.
A picture is taken only as an address on core's own origin (`src/auth/core-links.ts`), since it is the one image a page shows from beyond this app
— as are the launcher's icons — and the policy admits no other (§5.2).

The launcher, in suite mode, is core's list of the apps this person may open, asked **as the person themselves** with their own refresh token — the one
`offline_access` was asked for — at `GET /api/account/apps`, which is not found running alone, since there is no instance to ask. What comes back is held to
what a page may draw: a name cut to a line, an address to open only over http(s), an icon only from core's own origin, and Plainwrite itself left out of its
own launcher (`src/frame/launcher-apps.ts`, tested both from core and from the device). The list is kept on the device per account, so the launcher opens with
no network, and is forgotten when the person signs out, as their unsaved text is. A call that fails changes nothing but the call — core out of reach, a core
that lists no apps, a person with no token for it yet — leaving what the device had, and with nothing to draw, nothing is drawn (§5.3). The frame draws no
launcher on a phone.

- **Home:** the person's projects as tiles, laid out as core's launcher lays out apps, and as wide as it: a dashed tile first that makes a new
  project, and on each project's tile its description, its drafts' count, its site's build state and, beneath the divider, what the site is
  built with (`astro`; Jekyll's later, §19) as core's launcher says what kind of app, or that it is not set up or not connected yet. The engine is
  what the site's `plainwrite.json` said when Plainwrite last read it, kept on the project, so the home asks GitHub nothing. The person's role
  is not said: what they may do is what the sidebar offers them.
- **New project:** a dialog over the page it was opened from, by the home's dashed tile, its empty state's button or the sidebar's _New project_,
  asking for the name, a description, the repository, the maker's GitHub token and whether editors publish with it, ticked (§11.3). GitHub
  checks the token before anything is kept (§11.2); a refusal is said in the dialog with what was typed kept, and a project made opens on its
  page. `/projects/new` is the same form as a page, for a link opened on its own or followed before the page has its script.
- **A project:** the sidebar lists _Home_ first, as home's sidebar does, then the project, its collections, _Drafts_ (with how many are ready),
  _Media_, _History_ and, for the owner, _Settings_. The top of the page shows the project's description, the head commit's build state and the
  site's link; beneath them, every entry of every collection in one table — its title, collection, date and where it stands (published, in a
  draft, new, deleted in a draft), newest first and sortable by any column, with drafts of new entries among them — or, with none, that there are
  none yet; a project with no repository says so, with the way to connect one for its owner. The page offers none of the sidebar's places
  again.
- **A collection:** its entries in a table as the project's page has them — title and file, a column for each other `summary` field, date and
  where each stands, with drafts of new entries among them — in the order `sort` gives until a column is chosen; a filter by text, and _New
  entry_ at the top.
- **An entry:** its title as the page's heading as it is typed, beneath the way back to its project and collection; held at the top as the page
  scrolls, whether it is saved, _Publish_ (editors) or _Mark ready_ (contributors), and _More_ (rename the file, _Discard draft_, delete the entry).
  Beneath, the title large and the body editor, with the other fields and the file's path and the blob its draft began from beside them on a
  desktop (in a right column), stacked on a phone.
- **Media:** the library, as a grid: every member browses it, editors and owners upload, and each file says whether it is on the site yet.
- **Publish:** a dialog with what will be committed (files added, changed, removed, media) and the message; then progress, then the build state.
- **Conflicts:** §10.2's screen.
- **History:** the project's publishes from Plainwrite, newest first: who, what, the commit, its build state.
- **Settings (owner):** the name and description; the repository and branch; the GitHub token and sharing; the site's model
  (`plainwrite.json` as a form, each change committed); members and invitations; delete.
- **Account settings:** name and email (read only from core in suite mode), commit identity, the person's own GitHub tokens per project, sessions,
  export, deletion.

Responsive, keyboard-complete, light and dark. What `@sovereignfs/ui` lacks (the rich Markdown editor, the source editor, the side-by-side compare
and three-way merge view) is built there first (epic 13).

Nothing of the frame is forked, and a test holds the line (§5.3): nothing in the app asks what width it is, no page draws a header, a sidebar or a body of its
own, the shell's own names belong to the frame, and no CSS of the app reaches past the design system's tokens into its internals.

## 15. Settings

Per account: as §14's account settings. Per project: as §14's project settings. Per operator, by environment: the shared names of
`contracts/env.md` (the address, the sign-in, core, the database, mail), and Plainwrite's own: `PLAINWRITE_WORKER` (`on` or `off`),
`PLAINWRITE_MIGRATIONS_DIR`, `PLAINWRITE_GITHUB_API_URL` (GitHub's own unless set; https, except on localhost, since every call carries a
token to it) and the limits of §17. `PLAINWRITE_ENCRYPTION_KEY` and `_PREVIOUS` encrypt tokens (§11.2). Each is declared once
through `@sovereignfs/config` (`src/config/`), given in `.env.example`, and read nowhere else; a wrong or missing one stops the server at
start-up, naming it and never its value.

## 16. A person's data

- **Export of an account:** the account, its memberships, its commit identity, and the drafts it last wrote, as one JSON file. Never tokens.
  Media and published content are in the repositories already.
- **Deleting an account:** as Shopper's §19 in shape (one routine, safe to run twice, and again where it was cut short): the person's tokens are
  deleted; projects they own and that have other members pass to the longest-standing editor, or with no editor to the longest-standing member,
  as a hand-over does (§12); projects with no other member are deleted (§12); their drafts stay with their projects, marked "by a former
  member"; invitations they made, and ones waiting for their address, are revoked, and their address is taken off invitations. Their name stays
  on publish history, and nothing else of them. Standalone it is reached from their account page, after their password; in suite mode from core's
  account-deleted notice.

## 17. Limits

Every limit is the operator's to raise or lower, with a `PLAINWRITE_LIMIT_*` setting: projects per person (20), members per project (50),
media per file (10 MB), a draft's body (1 MB), drafts per project (1 000), files per publish (100). GitHub's own limits (rate, tree size, file size) are said in words when met.

## 18. Data model and database

### 18.1 Database

As Shopper's §20.1, with `PLAINWRITE_`. `PLAINWRITE_DB_DIALECT` is `sqld` (default; namespaces `plainwrite` and `plainwrite_auth`), `sqlite`
(`file:/data/plainwrite.db`, `plainwrite_auth.db` beside it) or `postgres` (schemas `plainwrite` and `plainwrite_auth`). **Two stores:** the
app's, in Drizzle, with a schema and a migration set per dialect, generated (`pnpm db:generate`), applied at start-up under a lock and held to
each other by a parity test; and the sign-in's, whose tables are `@sovereignfs/auth`'s, core sign-in's, the SDK's stores and the vault's,
each migrated by its own history. On PostgreSQL both share **one pool**, so that together they never pass `PLAINWRITE_POSTGRES_POOL_MAX`: the
app's tables are named with their schema, and the pool's `search_path` is the sign-in's. Standard SQL, values bound; no trigger, extension or
foreign key of Plainwrite's own; every deletion names what it deletes, in a transaction. Tests read `PLAINWRITE_TEST_*` only.

### 18.2 Tables

The app's tables, in its own store; better-auth's are in the sign-in's (§18.1). Ids are UUIDs made by the server; times `epochMs`.

| Table                                      | Columns                                                                                                                                                                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `person`                                   | `id`, `account_id`, `name`, `email`, `core_sub`, `commit_name`, `commit_email`, `deleted_at`, `created_at`, `updated_at`                                                                                                                          |
| `project`                                  | `id`, `name`, `description`, `engine`, `provider` (`github`), `repo_owner`, `repo_name`, `branch`, `token_shared`, `owner_id`, `deleted_at`, `created_at`, `updated_at`                                                                           |
| `member`                                   | `project_id`, `person_id` (the key), `role`, `added_by`, `added_at`                                                                                                                                                                               |
| `invitation`                               | `id`, `project_id`, `email`, `role`, `token_hash`, `created_by`, `created_at`, `expires_at`, `accepted_by`, `accepted_at`, `revoked_at`                                                                                                           |
| `github_token`                             | `id`, `project_id`, `person_id`, `secret` (encrypted), `kind` (`fine_grained`, `classic`), `login`, `github_id`, `last4`, `expires_at`, `state`, `checked_at`, `last_used_at`, `warned_week_at`, `warned_day_at`, `refused_told_at`, `created_at` |
| `draft`                                    | `id`, `project_id`, `collection`, `path`, `new_path`, `kind` (`create`, `edit`, `move`, `delete`), `base_sha`, `fields` (JSON), `body`, `format`, `ready`, `version`, `created_by`, `updated_by`, `created_at`, `updated_at`                      |
| `publish`                                  | `id`, `project_id`, `commit_sha`, `published_by`, `token_id`, `paths` (JSON), `message`, `state`, `error`, `created_at`                                                                                                                           |
| `repo_cache`                               | `project_id`, `kind` (`tree`, `blob`, `config`, `astro`, `entry`), `sha` (the key), `value`, `read_at` — pruned by a job                                                                                                                          |
| `notice`                                   | `id`, `person_id`, `project_id`, `kind`, `created_at`, `read_at`, `delivered_at`                                                                                                                                                                  |
| `mail_outbox`, `credential`, `rate_bucket` | As Shopper's                                                                                                                                                                                                                                      |

`repo_cache` is a cache only: deleting it loses nothing.

## 19. Phase 2, in outline

- **Jekyll:** collections from `_config.yml` and `_posts`' dated names, the same `plainwrite.json` with `engine: "jekyll"`.
- **GitLab and Forgejo** as providers, with their tokens.
- **Previews of drafts:** a draft committed to a preview branch for the host's branch previews, and its link.
- **Publishing by pull request,** for protected branches and for review.
- **Data collections:** JSON and YAML files (`file()` loader) as forms.
- **MDX components** as insertable blocks, declared in `plainwrite.json`.
- **Review:** comments on drafts, and a contributor's draft approved before it can be published.

## 20. Later

A GitHub App beside tokens (no personal token at all); a read API for the content; visual editing on the page; media in object storage; scheduled
publishing; Hugo and Eleventy; end-to-end encryption of drafts and tokens under the suite's keys; offline writing; passkeys and an authenticator
app for local accounts.

## 21. Open questions

None at present. Every question raised so far is settled in §22. A new question goes here as a proposal until the owner answers it.

## 22. Decision log

| Date       | Decision                                                                                                                                                                                                                     | Rejected, and why                                                                                                                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-11-28 | **A new app of its own,** named Plainwrite; planned from nothing, with no tie to any other app's format or code                                                                                                              | Building it into another app of the suite: the owner's choice to make it standalone                                                                                                                |
| 2026-11-28 | An app of the suite in the shape of Shopper and Tally; **every feature works alone**                                                                                                                                         | The owner's rule for every app of the suite                                                                                                                                                        |
| 2026-11-28 | **A plain Astro project,** with Jekyll later                                                                                                                                                                                 | A repository in a format of Plainwrite's own: the owner's choice; sites must stay as they are                                                                                                      |
| 2026-11-28 | **`plainwrite.json` in the repository is the source of truth; `content.config.ts` is read too, parsed statically, never run;** the config wins                                                                               | Running `content.config.ts` in a sandbox (untrusted code on the server); Astro's file winning; fields kept only in Plainwrite's database (not versioned with the site)                             |
| 2026-11-28 | **The MVP is a git-backed editor:** a field form and a body editor, committing through the git host                                                                                                                          | A content API the site queries; visual editing on the page (both larger, both later)                                                                                                               |
| 2026-11-28 | **GitHub only in phase 1, behind a provider interface** for GitLab, Forgejo and others                                                                                                                                       | Several hosts at once; plain git over SSH or HTTPS (no statuses, no protection rules)                                                                                                              |
| 2026-11-28 | **Drafts in Plainwrite's database; publish is one commit**                                                                                                                                                                   | Committing straight to the branch on every save (a build per save); a drafts branch and pull requests (later, §19)                                                                                 |
| 2026-11-28 | **A change made elsewhere since the draft began is detected and shown;** the person chooses, per field and in the body                                                                                                       | Refusing and reloading the draft (loses work); last write wins (loses others' work)                                                                                                                |
| 2026-11-28 | **Media are committed into the repository,** in a folder set per site                                                                                                                                                        | Object storage (later); both at once                                                                                                                                                               |
| 2026-11-28 | **Markdown in a rich editor; MDX in a source editor;** MDX components as blocks later                                                                                                                                        | MDX components in the MVP (much larger); Markdown only                                                                                                                                             |
| 2026-11-28 | **Members per project: owner, editor, contributor;** a contributor drafts, an editor publishes                                                                                                                               | One person per project; access by GitHub collaborators only                                                                                                                                        |
| 2026-11-28 | **After a publish, the host's build status and the site's link,** read from GitHub; Plainwrite never builds or deploys                                                                                                       | Previews of drafts in the MVP (later, §19); nothing                                                                                                                                                |
| 2026-11-28 | **Access by a GitHub personal access token.** The owner connects the repository with theirs and **declares the project shared or not:** shared, members publish with it and need no token; not shared, each brings their own | A GitHub App in the MVP (later, §20)                                                                                                                                                               |
| 2026-11-28 | **Sign-in as the other apps of the suite, Shopper's being the model:** `@sovereignfs/auth`, suite mode or standalone, never both                                                                                             | Sign-in of Plainwrite's own design                                                                                                                                                                 |
| 2026-11-28 | **No end-to-end encryption in the MVP;** tokens encrypted at rest with the server's key                                                                                                                                      | Encrypting drafts under the suite's keys now (later, §20)                                                                                                                                          |
| 2026-11-28 | **Port 3008 (3012 until 2026-12-02, when the owner changed it), settings prefixed `PLAINWRITE_`, repository `sovereignfs/plainwrite`**                                                                                       | Another port (3010 is PaperTrail's, 3011 Foundry's)                                                                                                                                                |
| 2026-11-28 | **Standalone sign-up is by invitation by default:** the first account, then invitation holders                                                                                                                               | Open sign-up (anyone who reaches the instance)                                                                                                                                                     |
| 2026-11-28 | **Reads always use the owner's token;** "shared" governs commits only                                                                                                                                                        | Each member reading with their own token (a member without one could not even draft)                                                                                                               |
| 2026-11-28 | **In a shared project, a member's own token wins** when they have set one; the commit is then fully theirs                                                                                                                   | Always the shared token (a member could not commit as themselves)                                                                                                                                  |
| 2026-11-28 | **A draft is the project's:** one per entry, seen and continued by every member who may edit                                                                                                                                 | Personal drafts (a contributor's work would not reach editors)                                                                                                                                     |
| 2026-11-28 | **Several drafts can be published in one commit,** from the Drafts page and a collection's list                                                                                                                              | One entry per publish (a build per entry)                                                                                                                                                          |
| 2026-11-28 | **When the branch moved during a publish, retry once,** only if the new commits touch none of the drafts' files                                                                                                              | Never retrying (needless failures when someone else pushed)                                                                                                                                        |
| 2026-11-28 | **The default commit email is a no-reply address,** `<person-id>@users.noreply.<PLAINWRITE_URL's host>`; the sign-in email only by choice                                                                                    | The sign-in email by default (published in the site's history without asking)                                                                                                                      |
| 2026-11-28 | **A "ready for review" flag in phase 1,** with a notice to editors; full review is phase 2                                                                                                                                   | No signal until phase 2                                                                                                                                                                            |
| 2026-11-28 | **Online only in phase 1;** unsaved text kept in the browser until saved                                                                                                                                                     | Offline drafting with sync (much larger)                                                                                                                                                           |
| 2026-11-28 | **The schema is served by every Plainwrite at `/schema/v1.json`** and published with each release                                                                                                                            | One fixed public address                                                                                                                                                                           |
| 2026-11-28 | **Media are a library:** an upload is committed to the repository at once and every member sees it; editors and owners upload                                                                                                | Holding uploads with a draft until publish (not available to others until then); contributors uploading                                                                                            |
| 2026-11-28 | **Uploads are committed to a branch of their own, `plainwrite/media`,** and a publish brings those an entry uses to the site's branch, in its one commit                                                                     | Committing to the site's branch (a build and a change to the live branch for each upload); serving the live site from the media branch (public repositories only, or a change to the site's build) |
| 2026-11-28 | **The database layer is §18.1's:** Drizzle, generated migrations, a store of its own for sign-in; the template's layer is replaced                                                                                           | Keeping the template's layer (hand-written SQL; sign-in tables in the app's database)                                                                                                              |
| 2026-11-28 | **The template's notes page, file routes, storage and Web Push are removed**                                                                                                                                                 | Keeping Web Push (the design's notices are the bell and email)                                                                                                                                     |
| 2026-11-28 | **The MVP only adds to the media library**                                                                                                                                                                                   | Removing not-yet-published files from the library                                                                                                                                                  |
| 2026-11-28 | **Testing, for now:** reading against the sample site `sovereignfs/fjord-sample-ssg-astro`, publishing against the fake GitHub, with no live write. The sample is private, so none of its content is committed here          | A sandbox repository with test tokens now (it waits until later)                                                                                                                                   |
| 2026-11-28 | **Tokens are encrypted under `PLAINWRITE_ENCRYPTION_KEY`** (and `_PREVIOUS`), which an instance can generate; the gap is raised in `sovereign`                                                                               | The contract's key ring, which an instance cannot generate, so a hosted operator would set it by hand                                                                                              |
| 2026-11-28 | **Cloudflare's build status needs a classic token:** with a fine-grained one alone and nothing reported, Plainwrite says so and links to the commit                                                                          | Showing nothing without saying why; advising classic tokens to everyone                                                                                                                            |
| 2026-11-28 | **Starlight is known by name:** `docsLoader()` and `docsSchema()` give its folder, pattern and the fields people write                                                                                                       | Setting Starlight sites up from their folders                                                                                                                                                      |
| 2026-11-28 | **Only `src/content.config.ts` (and its `.js`, `.mjs`, `.mts` forms) is read;** an older site is set up from its folders                                                                                                     | Reading the older `src/content/config.ts` as well                                                                                                                                                  |
| 2026-11-28 | **A member made a contributor loses their token for the project:** nobody keeps a stored token they have no use for and cannot see                                                                                           | Letting a member of any role see and remove their own: it would stay stored, and come back into use if they were made an editor or owner again                                                     |
| 2026-12-07 | **Sharing is asked as the project is made, with the box ticked,** so that an editor the owner invites publishes at once with the owner's token, never shown it; the settings still turn it off                               | Off until the owner found it in the settings (an invited editor was asked for a token first); shared always, with no choice                                                                        |
| 2026-12-07 | **Every commit's committer is `plainwrite_bot`,** at a no-reply address of the instance's, whoever's token pushed it; the author is still who wrote it, and the publish's row keeps whose token it was                       | The token's GitHub account, as before (a shared token's owner named on others' commits); `plainwrite_bot` as author too (who wrote it would be lost)                                               |
