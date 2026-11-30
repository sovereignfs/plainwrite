# Changelog

What changed in each version of Plainwrite, newest first, in the form of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [semver](https://semver.org/). A version's section is written in the change that sets the version, dated that day, and
becomes its GitHub release's notes (RELEASING.md).

## [Unreleased]

### Added

- The app, from the suite's app template.
- The licence (AGPL-3.0-or-later), formatting, linting and tests.
- Settings checked at start-up: a wrong or missing one stops the server, naming it.
- The database on sqld, a SQLite file or PostgreSQL, made and migrated at start-up.
- A content security policy and the other security headers on every response.
- One container image, with Compose setups for sqld, a database file and PostgreSQL.
- Releases publish that image for amd64 and arm64, tagged `X.Y.Z`, `X.Y` and `latest`, with a build provenance attestation.
- An entry's file can be read and written back without loss: what is not edited stays byte for byte, and an edited field changes only its own
  lines. No screen uses it yet.
- A collection's entries are found in the repository, with the ids Astro gives them and the fields the collection's list shows, sorted and
  filtered by text. A file that has not changed is not read from GitHub again. No screen shows them yet.
- A draft's fields can be checked against its collection's, in the browser and on the server alike: what is missing or of the wrong kind is
  said in words that name the field. No screen uses it yet.
