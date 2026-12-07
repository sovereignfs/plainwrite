# Changelog

What changed in each version of Plainwrite, newest first, in the form of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [semver](https://semver.org/). A version's section is written in the change that sets the version, dated that day, and
becomes its GitHub release's notes (RELEASING.md).

## [0.2.0] - 2026-12-07

How Plainwrite presents itself, in a browser and on an instance: its own wordmark and page titles, the person's picture in the header, the suite's
launcher, the projects as tiles on the home, a new project made in a dialog and connected as it is made, its token shared with the editors you invite
unless you choose otherwise, commits made by `plainwrite_bot`, and a page with nothing at it drawn in the frame like every other page. Nothing to change
to upgrade: no setting, port or path moves, and the column a project's description is kept in is added by itself at start, as is the one the site's
engine is kept in. It asks Sovereign for nothing it did not ask before.

### Added

- **The launcher of the apps you may open,** on an instance: what Sovereign says you may open, at the right of the header on a wide screen, opening with no
  network from what your device kept of them and gone when you sign out. Running on its own there is nothing to list, so nothing is drawn. Sovereign needs to
  be 0.141.0 or later to list anything; before that the launcher has nothing to show. Only an app's name, an address to open over http(s) and an icon from
  Sovereign's own address are ever drawn, and Plainwrite leaves itself out of its own launcher.
- **A project has a description,** one line of up to 160 characters, given as it is made or later in its settings, and shown on its tile on the home.

### Changed

- **A new project is made in a dialog, and connected as it is made:** the home's dashed tile, its empty state and the sidebar's _New project_ open it
  over the page you are on, asking for the project's name, a description, its repository and your GitHub token. GitHub checks the token before anything
  is kept, so a refused token leaves no project behind and what you typed stays in the dialog; the project you make opens on its page, connected to its
  repository's default branch, which its settings can still change. A repository and a token are now needed to make a project. `/projects/new` is the
  same form as a page.
- **The token you make a project with is shared unless you untick it:** the new project's dialog asks _Let editors publish with this token_, ticked, so
  that an editor you invite publishes at once with your token and needs none of their own. They are never shown it, nor anything of it. Replacing the
  token in the settings keeps the choice, and _Share my token_ there still turns it off. A project made before keeps the choice it had. The settings
  say above the invitation whether someone you invite will need a token of their own.
- **Every commit Plainwrite makes is committed by `plainwrite_bot`,** at an address of your instance's that reaches nobody
  (`plainwrite_bot@users.noreply.<your Plainwrite's host>`): a publish, an upload to the media library and `plainwrite.json`. The author is still who
  wrote the change; the committer was the GitHub account whose token pushed it, so an owner who shares their token is no longer named on every
  member's commit. Whose token pushed a publish is still kept in the project's history in Plainwrite.
- **A project's settings save its name and description together,** with _Save name and description_, in place of _Rename_.

- **The home shows your projects as tiles, as Sovereign's launcher shows its apps, and as wide as it:** a dashed tile first to start a new project, each
  project's drafts and build on its tile, and beneath them what its site is built with (`astro`), or that it is not set up or not connected yet. Your
  role in a project is no longer written out: what you may do is what the project's sidebar offers you. The line saying who you are signed in as
  is gone; your name is at the top of the avatar's menu.
- **A project's page lists every entry of its site in a table:** title, collection, date and whether it is published, in a draft, new or being
  deleted, newest first and sortable by any column, with _Continue_ on a draft and _Edit_ on the rest. With no entries it says there are none yet, and
  a project with no repository says so, with the way to connect one. The list of collections it showed before is in the sidebar, as are its
  _Drafts_, _Media_, _History_ and _Settings_, which the page no longer repeats as buttons.
- **A collection's page is a table too,** as the project's page is: each entry's title with its file beneath, a column for each other field the
  collection's `summary` names, its date and where it stands, with drafts of new entries among them now, in the order the collection's `sort` gives
  until you choose a column. _New entry_ is at the top of the page, and the filter is a search box with a way to clear it.
- **The entry's page is laid out for writing:** its heading is the entry's title as you type it, under the way back to its project and
  collection, and the top of the page stays in view as you scroll, with whether it is saved, _Publish_ (or _Mark ready_) and a _More_ menu (⋮)
  holding _Rename file…_, _Discard draft_ and _Delete entry_, which were buttons at the foot of the page. The title is a large box above the body,
  and the file's path and where its draft began are in a _File_ section beside the other fields.
- **Every page is as wide as the home,** and as Sovereign's launcher, with the same margins either side: a project, its drafts, its settings and your
  account were a narrow column in the middle of the screen.
- **A project's sidebar starts with Home,** as the home's sidebar does, in place of _All projects_ at its foot, which led to the same page.

### Fixed

- **A page with nothing at it is drawn in a frame of its own** — the wordmark above it and the shell around it that a dialog, a drawer or a toast stops
  below. It was a page hanging outside the app's own shell: no header, no way home but the browser's, and nothing for an overlay to stand on.
- **The header's brand is the wordmark `plainwrite.`** — the name in lower case with a dot after it, in the design system's own face at its heaviest —
  as the suite's other apps draw theirs, where it was before plain text that read as a heading rather than a mark. It is still the link home, and a
  screen reader is still given the proper name "Plainwrite".
- **A page's title says which app it is:** the page's own name and then "· Plainwrite" (`Account · Plainwrite`, `Security · Plainwrite`), as the suite's
  other apps have it, where before every page's title said only "Plainwrite".
- **The app's name is written once,** in `src/brand.ts`: the wordmark, the auth cards, the manifest, the install prompts and what core and GitHub are told
  all read it from there, and `src/brand.test.ts` refuses a change that gives the name in a slot of its own.
- **The header's avatar shows the person's picture** where they have one through core, where before it always showed their initials. The address is taken
  only when it is one on core's own origin, and the page's policy admits that origin for images and nothing else — running alone, where there is no core, a
  page still loads no image from beyond itself.

## [0.1.0] - 2026-12-02

The first release of Plainwrite, so everything below is new and there is nothing to upgrade from. It is one container image, run alone or as an app of a
Sovereign instance, on sqld, a SQLite file or PostgreSQL; it needs its address, two secrets and a database, and to publish anything a GitHub token of its
own. Nothing is written to a site's repository that a person did not press Publish for.

### Added

- **Plainwrite**, a git-backed headless CMS for static sites, Astro first. A person connects an Astro site's GitHub repository with a personal access
  token, and may share that token with the project's members; writes its entries in a field form and a Markdown editor (MDX as source), with images from
  the project's library; and publishes them as one commit to the site's branch. It runs on its own with accounts of its own, or as an app of a Sovereign
  instance, signing in through it.
- **Projects and members**, with three roles (owner, editor, contributor), invitations by a link that works once, and a token for the owner and for each
  member who brings one. Sharing the owner's token lends GitHub access, never a role. A member's commit identity defaults to an address that reaches nobody.
- **The site's model**, `plainwrite.json`, drafted from the site's `content.config.ts` without running it, committed by the owner, and checked against
  Astro's for drift.
- **Entries** found as Astro finds them, read and written back byte for byte except where edited, with their fields checked as the form and the server
  both check them.
- **Drafts**, the project's, saved as the person types, with two people typing at once never losing either's text, and a draft that can be marked ready for
  an editor to look at.
- **A library of images**, committed at once to a branch of its own that changes nothing on the site, and brought to the site by the publish that uses them.
- **Publishing as one commit** of the drafts, the images they use, renames and deletions, or nothing: a failure at any step leaves the branch and the
  drafts as they were. A file that changed elsewhere since a draft began is shown field by field and as a three-way merge, and nothing is written over it.
  A publish or a preview names a hundred drafts at most, and uploads, previews and publishes are counted per person, so that one editor cannot spend the
  project's GitHub token for everyone.
- **The host's build** read for each publish (building, live, failed, or none reported), with the site's link, and a history of publishes.
- **Screens** in the suite's frame, at a desktop's and a phone's width: home, a project, its collections, drafts, library, history and settings, an entry,
  the publish dialog and the conflict screen, and the account's. A bell shows what Plainwrite has to tell a person; hosted, core's bell, mail and activity
  carry it too, and alone, mail does where there is a mail server.
- **Sign-in through a Sovereign instance**, and its notices: logging out ends the person's sessions here, and an account deleted there is deleted here.
- **An export** of the person's account, memberships, commit identity and the drafts they last wrote, which core asks for; never a token.
- **`pnpm seed`**, a realistic Plainwrite on a fake GitHub to develop against, and a site owner's guide.
- The licence (AGPL-3.0-or-later), formatting, linting and tests; settings checked at start-up, a wrong or missing one stopping the server and naming it;
  the database on sqld, a SQLite file or PostgreSQL, made and migrated at start-up; a content security policy and the other security headers on every
  response; one container image with Compose setups for each database, published for amd64 and arm64.

### Security

- A written review of this release, `docs/security/review-phase-1.md`: tokens, the commit, parsing a repository's files, media, access, invitations,
  sign-in through core and deletion. Its findings are fixed or accepted there, and two checks that need a live instance and a person's walk are named as still
  open. The phase 1 code was read again the same day and followed with six more: a preview that cost the project's GitHub token uncounted, a batch of notices
  that could be claimed and left unsent, kept text that outlived a session ended without signing out, a sweep of spent rate buckets that never ran, and three
  small trusts. One is left to the owner: whether a publish may take away a library image its drafts never used.
