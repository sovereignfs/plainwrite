# Research 0001 — Astro and GitHub, confirmed

**Date:** 2026-11-28 · **For:** workstream 0001, leg 2 · **Answers:** the questions of the spike task in
[`docs/epics/site-model.md`](../epics/site-model.md)

Each answer says how it is known:

- **Built** — observed by building a real site.
- **Observed** — observed on GitHub itself, reading only.
- **Docs** — stated by the product's documentation.
- **Unconfirmed** — neither; it needs the sandbox repository that is deferred (`DESIGN.md` §22), and the code that depends on it must not
  assume it.

## 1. What changes the plan

| #   | Finding                                                                                                                                                                                  | Effect                                                                         |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 1   | A fine-grained token cannot read check runs, and Cloudflare's builds report only check runs.                                                                                             | Build status cannot be shown for such a site with the token Plainwrite advises |
| 2   | Starlight, a common Astro theme, declares its collection with `docsLoader()` and `docsSchema()`, which static parsing cannot follow.                                                     | Its sites would be set up by hand, from the folders                            |
| 3   | Astro 7 refuses the older content config, `src/content/config.ts`; sites on Astro 5 and earlier may still use it.                                                                        | Whether to read it at all                                                      |
| 4   | A `reference()` to an entry that is not there does not fail the build; an image that is not there does. An `image()` field takes only a path relative to the entry: a public path fails. | Validation and media references (applied to `DESIGN.md` §6 and §9)             |
| 5   | Vercel builds every push to every branch, and no commit message marker that stops it is documented.                                                                                      | The media branch needs a setting on Vercel's side (`DESIGN.md` §9 says so)     |

Items 1 to 3 were decisions for the owner, settled the same day (`DESIGN.md` §22). Nothing found contradicts a locked decision outright: a commit's author and
committer can both be set.

## 2. Astro

Current releases, 2026-11-28: `astro` 7.4.13, `@astrojs/starlight` 0.43.2, `create-astro` 5.3.2; Zod 4 inside Astro. Built: the official blog
template and the official Starlight template, with probe entries.

| Question                    | Answer                                                                                                                                                                                                                                     | How   |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| Where is the content config | `src/content.config.ts`; `.js`, `.mjs` and `.mts` work too. `src/content/config.ts` stops the build (`LegacyContentConfigError`, removed in Astro 6)                                                                                       | Built |
| How `z` is imported         | The blog template imports `z` from `astro/zod`; from `astro:content` still works                                                                                                                                                           | Built |
| The forms templates use     | `defineCollection({ loader: glob({ base, pattern }), schema })`; `schema` an object, or `({ image }) => z.object({...})`; `z.string()`, `z.coerce.date()`, `.optional()`, and `z.optional(image())`; `export const collections = { blog }` | Built |
| `glob()`                    | `base` is relative to the project root and may be outside `src/`; `pattern` is a string or a list, where `!` excludes. Files starting with `_` are included unless the pattern excludes them                                               | Built |
| An entry's id               | The frontmatter's `slug`, kept as written, when given. Otherwise the path under `base` without its extension, each folder and name made a GitHub-style slug (lower case, spaces to `-`, `_` kept), and a trailing `/index` removed         | Built |
| `image()`                   | The path is relative to the entry: `./photo.jpg`, `photo.jpg` and `../photo.jpg` all work. A public path (`/img/a.jpg`) and a missing file fail the build                                                                                  | Built |
| Images in the body          | Relative paths are optimised; public paths pass through as written; a missing relative file fails the build                                                                                                                                | Built |
| `reference()`               | The value is the entry's id (`author: asha`). A missing one logs an error, and the build still succeeds                                                                                                                                    | Built |
| Frontmatter                 | YAML or TOML (`+++`). Keys the schema does not name are ignored. A YAML date is midnight UTC; other date strings (`Jul 08 2022`) are read in the build machine's local time                                                                | Built |
| Starlight                   | `loader: docsLoader()` (a glob of `src/content/docs/`, pattern `**/[^_]*.{markdown,mdown,mkdn,mkd,mdwn,md,mdx}`, `.mdoc` with Markdoc) and `schema: docsSchema()` (`title` required, `description` and many more optional)                 | Built |

The configs are kept as fixtures in `src/testing/astro/`.

## 3. GitHub

### 3.1 Writing

| Question                            | Answer                                                                                                                                                          | How         |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Author and committer                | Both settable (name, email, date). Without a `committer`, it is the author; without an `author`, the token's user. So Plainwrite sets both ([commits][commits]) | Docs        |
| How GitHub shows the pair           | —                                                                                                                                                               | Unconfirmed |
| A commit with no parent             | `parents` empty or left out writes a root commit ([commits][commits])                                                                                           | Docs        |
| A branch moved meanwhile            | An update without `force` refuses what is not a fast forward; the status is not documented beyond 422 ([refs][refs])                                            | Docs        |
| Making a branch                     | `POST git/refs` with `refs/heads/<name>`; not possible in an empty repository ([refs][refs])                                                                    | Docs        |
| Removing a file in a tree           | An entry with `sha: null`; removing a file that is not there is an error ([trees][trees])                                                                       | Docs        |
| A tree naming another branch's blob | Git stores a blob once per repository, so it should; no page says so                                                                                            | Unconfirmed |
| Branch protection's refusals        | Their status and words                                                                                                                                          | Unconfirmed |

### 3.2 Tokens and limits

| Question                 | Answer                                                                                                                                                                                                                             | How                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| Fine-grained permissions | Reads of refs, commits, trees and blobs: Contents read; blobs, trees, commits and refs written: Contents write; statuses: Commit statuses read; deployments: Deployments read; the repository: Metadata read ([perms][perms])      | Docs                   |
| Workflows permission     | The page lists Workflows write beside Contents write for refs; whether only a change under `.github/workflows/` needs it                                                                                                           | Unconfirmed            |
| Check runs               | A fine-grained token cannot call the Checks API ([tokens][tokens]); a classic one with `repo` can on a private repository ([checks][checks])                                                                                       | Docs                   |
| Knowing it may write     | `GET /repos/{owner}/{repo}` answers a `permissions` object, whose pages do not say whether it reflects the token's grants or the user's role; observed with an OAuth token to follow the role. No documented check without writing | Observed, in part      |
| Expiry                   | The response header `github-authentication-token-expiration` ([changelog][expiry], 2021); its form is not documented                                                                                                               | Docs, form unconfirmed |
| Rate limits              | 5,000 requests an hour; 403 or 429 with `x-ratelimit-remaining: 0` past it; secondary limits, among them 80 requests that create content a minute and 500 an hour ([limits][limits])                                               | Docs                   |
| Conditional requests     | A 304 answered to an authorised `If-None-Match` does not count ([practices][practices]); the count stayed the same in a real call                                                                                                  | Docs, observed         |

### 3.3 What hosts report on a commit

Read from public repositories; the shapes are kept, without addresses, in `src/testing/github/host-reports.ts`.

| Host                      | Check runs                                   | Commit statuses                                                   | Deployments                                        | How                    |
| ------------------------- | -------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------- | ---------------------- |
| Vercel                    | —                                            | `Vercel` or `Vercel – <project>`                                  | `Production` / `Preview`, with `– <project>`       | Observed               |
| Netlify                   | `Pages changed - <site>` and others          | `deploy/netlify`, `netlify/<site>/deploy-preview` (pull requests) | —                                                  | Observed               |
| Cloudflare Workers Builds | `Workers Builds: <name>`                     | none seen                                                         | none seen                                          | Observed               |
| Cloudflare Pages          | check runs, per its documentation ([cf][cf]) | unknown                                                           | unknown                                            | Docs; names unknown    |
| GitHub Pages              | not observed                                 | none seen                                                         | environment `github-pages`, by `github-pages[bot]` | Observed (deployments) |

Netlify's production deploys of a main branch were not seen reporting to GitHub in the repositories read.

### 3.4 The media branch on each host

| Host                                         | Builds another branch by default                                   | A commit message marker that stops it                                                                  | How           |
| -------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------- |
| Cloudflare Pages                             | Yes, every non-production branch ([cf-branches][cfb])              | `[CI Skip]`, `[Skip CI]`, `[CF-Pages-Skip]` and variants, as a **prefix**, any case ([cf][cf])         | Docs          |
| Netlify                                      | No, unless branch deploys are set up ([netlify][nl])               | `[skip ci]`, `[skip netlify]` anywhere ([Netlify's blog][nlskip], 2018); not on the current pages read | Docs, in part |
| Vercel                                       | Yes, every push ([vercel][vg])                                     | None documented. `git.deploymentEnabled` in `vercel.json` turns a branch off ([vercel-config][vc])     | Docs          |
| Vercel, the media branch's own `vercel.json` | Whether it is read for that branch                                 | —                                                                                                      | Unconfirmed   |
| GitHub Actions                               | Runs the workflows of the pushed commit; the media branch has none | `[skip ci]` and variants ([actions][ga])                                                               | Docs          |

So an upload's message starts with `[skip ci]`, which stops Cloudflare, Netlify and Actions. For Vercel, the owner sets the branch off (an
Ignored Build Step, or `vercel.json` on the site's branch), which Plainwrite's screens say.

## 4. What stays open, for the sandbox

Author and committer as GitHub shows them; a tree naming a blob only the media branch holds; branch protection's answers; the Workflows
permission; a check of write access; the expiry header's form; Cloudflare Pages' report; the media branch's own `vercel.json`; when a read of a
branch or a tree answers 409, which the documentation lists without saying why (Plainwrite takes it as a repository with no commit). The tasks
that depend on these build against the fake GitHub and are checked against the sandbox before the release (`DESIGN.md` §22).

## Sources

[commits]: https://docs.github.com/en/rest/git/commits
[refs]: https://docs.github.com/en/rest/git/refs
[trees]: https://docs.github.com/en/rest/git/trees
[perms]: https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens
[tokens]: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
[checks]: https://docs.github.com/en/rest/checks/runs
[expiry]: https://github.blog/changelog/2021-07-26-expiration-options-for-personal-access-tokens/
[limits]: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
[practices]: https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api
[cf]: https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/
[cfb]: https://developers.cloudflare.com/pages/configuration/branch-build-controls/
[nl]: https://docs.netlify.com/deploy/deploy-types/branch-deploys/
[vg]: https://vercel.com/docs/git/vercel-for-github
[vc]: https://vercel.com/docs/project-configuration/git-configuration
[ga]: https://docs.github.com/en/actions/managing-workflow-runs-and-deployments/managing-workflow-runs/skipping-workflow-runs
[nlskip]: https://netlify.com/blog/2018/10/08/get-more-control-over-netlify-continuous-deployment-with-deploy-skipping
