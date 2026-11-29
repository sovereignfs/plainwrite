#!/usr/bin/env bash
# Tests for scripts/ci-changes.sh. Fast and dependency-free, so CI runs them.
#
# The cases that matter are the ones where a wrong answer is costly in one direction or the other: a document must not start the build, and
# a file that the build or the tests read must.

set -u

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
PASSED=0
FAILED=0

# expect "name" "code=… scripts=… image=…" path...
expect() {
  local name=$1 want=$2 got
  shift 2
  got=$(printf '%s\n' "$@" | "$HERE/ci-changes.sh" | tr '\n' ' ' | sed 's/ $//')
  if [ "$got" = "$want" ]; then
    PASSED=$((PASSED + 1))
    printf '  pass  %s\n' "$name"
  else
    FAILED=$((FAILED + 1))
    printf '  FAIL  %s\n          wanted: %s\n          got:    %s\n' "$name" "$want" "$got"
  fi
}

NONE="code=false scripts=false image=false"
CODE="code=true scripts=false image=false"
IMAGE="code=true scripts=false image=true"
SCRIPT="code=true scripts=true image=false"
ALL="code=true scripts=true image=true"

printf '\nchanges that need nothing\n'
expect "no changes at all" "$NONE"
expect "the root documents" "$NONE" README.md CHANGELOG.md CONTRIBUTING.md AGENTS.md CLAUDE.md ROADMAP.md RELEASING.md
expect "the documentation folder" "$NONE" docs/epics/foundation.md docs/workstreams/0001-mvp.md docs/research/0001-astro-and-github.md
expect "the licence" "$NONE" LICENSE
expect "the PR template and Dependabot's file" "$NONE" .github/PULL_REQUEST_TEMPLATE.md .github/dependabot.yml
expect "several documents together" "$NONE" ROADMAP.md CHANGELOG.md docs/epics/projects.md

printf '\nchanges that need the app jobs\n'
expect "a page" "$CODE" app/page.tsx
expect "a source file" "$CODE" src/projects/lifecycle.ts
expect "a test" "$CODE" src/projects/lifecycle.test.ts
expect "a style" "$CODE" app/globals.css
expect "a browser test" "$CODE" e2e/projects.spec.ts
expect "the browser tests' config" "$CODE" playwright.config.ts
expect "the publish workflow" "$CODE" .github/workflows/publish.yml
expect "the design, which a test reads" "$CODE" DESIGN.md
expect "a Markdown file that is not one of the documents" "$CODE" src/site/terms.md
expect "a document in a subfolder of the root that is not under docs" "$CODE" src/site/README.md
expect "a document and a source file together" "$CODE" CHANGELOG.md src/site/model.ts
expect "an unknown kind of file" "$CODE" something/new.thing
expect "a script the app runs" "$CODE" scripts/db-generate.mjs

printf '\nchanges that need the shell checks\n'
expect "another shell script" "$SCRIPT" scripts/another.sh

printf '\nchanges that need the image too\n'
expect "the lockfile" "$IMAGE" pnpm-lock.yaml
expect "package.json" "$IMAGE" package.json
expect "a migration" "$IMAGE" migrations/sqlite/0000_init.sql
expect "the manifest an instance reads" "$IMAGE" sovereign.manifest.json
expect "the image" "$IMAGE" Dockerfile .dockerignore
expect "the setups it is brought up in" "$IMAGE" deploy/compose.yaml
expect "a document in them" "$IMAGE" deploy/README.md
expect "the database code that runs at start-up" "$IMAGE" src/db/migrate.ts
expect "the sign-in's store, made at start-up" "$IMAGE" src/auth/store.ts
expect "the settings and keys checked at start-up" "$IMAGE" src/config/index.ts src/crypto/config.ts
expect "another folder's settings" "$IMAGE" src/mail/config.ts
expect "the jobs started with the server" "$IMAGE" src/jobs/index.ts
expect "what Next compiles to start it" "$IMAGE" instrumentation.ts instrumentation-node.ts proxy.ts
expect "Next's config" "$IMAGE" next.config.ts
expect "the workflow itself" "$IMAGE" .github/workflows/ci.yml
expect "a page and the Dockerfile together" "$IMAGE" app/page.tsx Dockerfile
expect "the script that brings them up" "$ALL" scripts/deploy-check.sh

printf '\nthe classifier itself\n'
expect "changing the classifier runs everything" "$ALL" scripts/ci-changes.sh
expect "changing its tests runs everything" "$ALL" scripts/test-ci-changes.sh

printf '\n%s passed, %s failed\n' "$PASSED" "$FAILED"
[ "$FAILED" -eq 0 ]
