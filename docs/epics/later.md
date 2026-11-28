# Epic 12: Later

## Status

📋 Chosen, not yet ordered.

## Overview

Larger steps, each with its own design or research first.

## Related

[`DESIGN.md`](../../DESIGN.md) §20

## Tasks

#### 📋 12.1 — A GitHub App

Installed on the site's repositories, so that no personal token is needed; commits made as the app, on behalf of the member.

#### 📋 12.2 — A content API

A read API over a site's published content, for sites and apps that fetch at build or run time.

#### 📋 12.3 — Visual editing on the page

Click-to-edit on the site itself. Needs a running build of the site, and with it a sandbox, another origin and its own security review.

#### 📋 12.4 — Media in object storage

An S3-compatible bucket per project, with addresses written into content, beside or instead of the repository.

#### 📋 12.5 — Scheduled publishing

A draft published at a chosen time, by the job runner.

#### 📋 12.6 — More generators

Hugo, Eleventy and others, each as an engine and a reader of its config, read as text.

#### 📋 12.7 — End-to-end encryption

Drafts and tokens under the suite's keys, as Shopper encrypts, so that the server holds no draft in plain text.

#### 📋 12.8 — Offline writing

Drafts written with no network and saved on return, with the conflicts that brings.

#### 📋 12.9 — Passkeys and an authenticator app

For standalone accounts, as the suite's other apps add them.
