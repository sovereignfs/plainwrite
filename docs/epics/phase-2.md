# Epic 11: Phase 2

## Status

📋 Candidates, ordered when 0.1.0 is out.

## Overview

The next steps after the MVP, each with its own design pass before it is ordered.

## Related

[`DESIGN.md`](../../DESIGN.md) §19

## Tasks

#### 📋 11.1 — Jekyll

Collections from `_config.yml` (`collections`, `collections_dir`) and `_posts`' dated file names, with `engine: "jekyll"` in `plainwrite.json`;
read as text, never run.

#### 📋 11.2 — GitLab

A provider for gitlab.com and self-hosted GitLab, with project access tokens; its commits API and pipeline statuses.

#### 📋 11.3 — Forgejo and Gitea

A provider for self-hosted forges, with their tokens and commit statuses.

#### 📋 11.4 — Previews of drafts

A draft committed to a preview branch, the host's branch preview found through its status, its link shown; who deletes the branch, and when.

#### 📋 11.5 — Publishing by pull request

For protected branches and for review: publish opens or updates a pull request; merging is the site owner's.

#### 📋 11.6 — Data collections

JSON and YAML files (Astro's `file()` loader, one file of many entries, and single settings files) as forms.

#### 📋 11.7 — MDX components as blocks

Components declared in `plainwrite.json` with their props, insertable in the rich editor; MDX written back faithfully.

#### 📋 11.8 — Review

Comments on drafts, and a project setting that a contributor's draft is approved before it can be published.
