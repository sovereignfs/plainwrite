# A site owner's guide

How to take an Astro site from a repository to a published post with Plainwrite. It assumes Plainwrite is running (the [README](../README.md)
says how) and that you have an account in it.

## 1. Make a token

Plainwrite reads and writes your site's repository through GitHub with **a personal access token** that you make and give it. It is stored
encrypted, used only by the server, and never shown back.

- **Make a fine-grained token** (GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens): choose **only the repository
  of your site**, and give it **Contents: read and write** and **Metadata: read**. For Plainwrite to show whether the host has built your site, also
  give it **Commit statuses: read** and **Deployments: read**.
- A **classic** token with the `repo` scope is accepted, but it reaches every repository of your account, so make a fine-grained one if you can.
- A fine-grained token cannot read **check runs**. Vercel, Netlify and GitHub Pages report through statuses and deployments, which it reads;
  Cloudflare reports through check runs, so Plainwrite says that host's build needs a classic token and links to the commit on GitHub instead.
- Tokens end. Plainwrite tells you a week and a day before yours does, and when GitHub stops accepting it.

## 2. Connect the repository

Press **New project** and give its name, a line saying what the site is if you like, the repository (its address on GitHub, or `owner/name`) and the
token. Leave **Let editors publish with this token** ticked for the editors you invite to publish with it, without a token of their own (see _Bring
others_). Plainwrite checks that the token reaches the repository and its default branch and that it may write, which GitHub does not say outright: it
makes an unreferenced blob, which changes no branch. Nothing is kept until GitHub accepts the token; then the project opens, connected. To replace the
token, or to publish to another branch, give it in the project's **Settings** with the token again, which is checked against that branch; replacing it
keeps it shared or not as it was. **Naming another repository later removes every member's token for this project**, and stops sharing, since nobody
gave a token for the new one.

## 3. Set the site up: `plainwrite.json`

A site is edited through a file at its root, `plainwrite.json`, which is the source of truth for Plainwrite: what it does not declare is not edited.
If your site has a `src/content.config.ts`, Plainwrite **reads it as text, never runs it**, and drafts the file for you: you see it as a form, change
what you like, and commit it. Anything it could not see is listed for you to fill in. A site with no content config is set up from its folders. Once
it is in use, Plainwrite warns you where Astro and the file drift apart, and offers the change that ends the warning.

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
        { "name": "pubDate", "label": "Published", "type": "date", "required": true },
        { "name": "tags", "type": "list", "of": "text" },
        { "name": "heroImage", "type": "image" }
      ],
      "summary": ["title", "pubDate"],
      "sort": { "field": "pubDate", "order": "desc" }
    }
  ]
}
```

- **`branch`** is the one branch Plainwrite reads and publishes to. A file that names another branch than the project's is not used.
- **`site.url`** is where the site is, shown as a link when the host does not report an address.
- **`media`**: `folder` is where uploaded images go in the repository, and `reference` is how an entry refers to one: `relative` (a path from the entry's
  file, which Astro's `image()` needs to optimise the image; the default when the folder is under `src/`) or `public` (an absolute path under `public/`).
- **A collection**: `name` (letters, digits, `_` and `-`), a `label`, its `folder` and `pattern` (matched against the repository as Astro's `glob()` matches
  it), `create` (the format, `md` or `mdx`, and a file name from `{slug}`, `{yyyy}`, `{mm}`, `{dd}` and fields' names), and how its list is shown: `summary`
  names the fields shown and `sort` the order.
- **Field types**: `text` (one line, or an area with `multiline`), `number` (`min`, `max`, `step`), `boolean`, `date` (`time` for a date and time),
  `select` (`options`, and `multiple`), `list` (of `text`, `number` or `select`), `image`, `reference` (to another collection's entries by their id) and
  `object` (a group of `fields`). Every field takes `name`, `label`, `help`, `required` and `default`; `hidden` keeps a field in the file and out of the form.
- **The format is held to strictly:** a key it does not have is refused, with the place in the file and why, and a file that fails leaves the project
  read only until it is fixed. A draft is never lost to it.

## 4. Write

The project's page lists every entry of the site, newest first, with where each stands. Open a collection and press **New entry**, or **Edit** on an
entry, there or in the project's list. The entry is a **draft**: the project's, one for each entry, which every member who may
edit sees and continues. It is saved a few seconds after you stop typing, and when you leave; if two people type in one at once, the second is shown the
first's version beside their own text, which is kept until they choose.

- **The fields** are a form built from the collection. A field the model has no control for, and a hidden one, survive a save untouched.
- **The body** is a rich editor with a Markdown view. A body the rich editor cannot hold without changing it (raw HTML, footnotes, reference-style links)
  opens in the Markdown view with the reasons, so that you never lose a byte you did not touch. An `.mdx` body is edited as source.
- **Images** come from the project's **library**. An editor or owner adds one, and it is committed at once to a branch of its own, `plainwrite/media`,
  which changes nothing on the site and asks for no build; the commit's message begins `[skip ci]`. **Vercel builds every branch and has no way to skip one
  by its message**: turn off builds for `plainwrite/media` there, or each upload builds your site. A publish brings the images an entry uses to the site's
  branch, in the same commit.
- **A file is written back byte for byte except where you edited it:** the frontmatter's key order, comments and quoting, and the line endings, are kept.
- **Rename and delete** are drafts too, under the entry's **More** (⋮) beside **Publish**, with **Discard draft**: a rename removes the old path and
  adds the new one in the same commit, and a deletion removes the file when published.

## 5. Publish

An **editor or owner** presses **Publish**. A dialog says what will be committed (files added, changed and removed, and the images that come with
them), then makes **one commit** on the project's branch, or nothing: a failure at any step leaves the branch and every draft as it was. Several drafts
can be published together from **Drafts**. The commit's **author** is the person who published (or, for a contributor's draft, who wrote it) under their
commit identity, and its **committer** is `plainwrite_bot`, whoever's token pushed it. A person's commit identity is, unless they set another, their name and an
address of Plainwrite's that reaches nobody; **their sign-in address is never used unless they put it there**. Set one in **Account** if you want GitHub to
link a commit to your profile.

Then Plainwrite reads what GitHub knows of the commit (its statuses, check runs and deployments) and shows it as **building**, **live** or **failed**,
with the site's link, for a few minutes. **History** keeps every publish with its build, and a failed build tells the one who published.

### When the file changed elsewhere

If a file changed on the branch since a draft began, publishing stops before it writes anything and opens the **conflict screen** for that draft: the
fields that differ, with your value, the file's new value and the value when you began, and the body as a three-way merge in which changes that do not
overlap are put together and the rest are shown side by side. You choose, and publishing goes on. **Nothing is ever written over a changed file** unless
you choose so there. A file deleted on the branch can be kept (written again) or its draft discarded.

### Branch protection

A branch that requires pull requests or signed commits refuses a direct push, and Plainwrite says so, in GitHub's words: this release publishes
straight to the branch. Publishing by pull request is planned. Until then, point the project at a branch that is not protected.

## 6. Bring others

In **Settings**, invite people by email as **editors** (edit, publish, upload) or **contributors** (draft, use the library, mark a draft ready; they cannot
publish, upload or discard others' drafts). You are shown a link to send, and it is mailed where there is mail. A link works for 14 days and one
acceptance, and you can take it back.

**Sharing your token** decides who publishes with what. It is chosen as you make the project, ticked, and changed in **Settings**. Shared, editors and
owners publish with **your** token and need no GitHub account; they are never shown it, nor anything of it, and **Settings** says above the invitation
whether someone you invite will need a token. Every member's reads (listing entries, reading files, build status) use it either way, so a member
without a token can still draft. Not shared, each member who publishes brings a token of their own, checked against the same repository, and is asked
for one when they press Publish. **Sharing lends GitHub access, never a role:** who may publish is still the role's. Turning it off takes effect at the
next publish, and those without a token of their own are told. A member's own token is used in preference to yours, and one GitHub has refused, or
whose end has passed, counts as none.

## 7. Your data

**Account** shows the commit identity, your own token for each project, and what an export holds; deleting your account removes your tokens and the
projects only you were in, hands a project that has others to the member who has been an editor longest, and keeps your name on what you published.
Repositories on GitHub are never touched by deleting a project or an account: `plainwrite.json` and the `plainwrite/media` branch stay in them.
