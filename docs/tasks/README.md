# Task cards

A task card is one small piece of a roadmap task (`ROADMAP.md`, `docs/epics/`), written so that an agent can do it without making a design
decision. The design is decided before the card is written; the card says what to build, where, and how to know it is done. If a card leaves
a decision open, that is a fault in the card: the agent stops and asks.

Cards are taken **in order**, one at a time, each on its own branch, and each is reviewed before the next begins.

## Rules for the agent taking a card

1. **Read first:** `AGENTS.md`, then the card, then every file the card lists under _Read first_. Do not skip this.
2. **Stay inside the fence.** Change only the files the card lists under _Files_. If the work seems to need another file, stop and ask.
3. **Tests first.** Where the card gives a test, add it exactly as written, run it, and see it fail before writing any code. Never change a
   test the card gives to make it pass; if a given test looks wrong, stop and ask.
4. **Build nothing the card does not ask for,** even what looks like the obvious next step. The next step is another card.
5. **Done means the card's _Definition of done_, every line of it,** and `pnpm run verify` passing. Paste the output of the commands it
   names in your hand-off.
6. **Stop and ask** when something is unclear, a command fails in a way the card does not explain, or the work would break a rule of
   `AGENTS.md`. Write the question under _Questions_ at the end of the card, in the working tree, and stop. A question is a good outcome; a
   guess is not.
7. **The commit message** is `type(scope): summary` under 72 characters, a body that says why, a `Verified:` line naming what was run, then
   **a blank line**, then your trailer (`Co-Authored-By: <your name> <address>`). Without the blank line git does not read it as a trailer.
   Check with `git log -1 --format=%B | git interpret-trailers --parse`: it must print the trailer. No task ID anywhere in the message.
8. **Commit only on the card's branch,** as the card says. Never push, never merge, never commit to `develop` or `main`. Never edit
   `ROADMAP.md` or an epic: the reviewer marks tasks done.

## The card template

```markdown
# <Card title>

**Task:** <roadmap ID and name> · **Card:** <n> of <m> · **Branch:** `feat/<slug>` from `develop` · **Depends on:** <earlier card, or none>

## Goal

One or two sentences: what exists when this is done, and why it is needed.

## Read first

- Files and design sections the agent must read before starting, with what to look for in each.

## Files

- **Change:** the files the agent may change or create. Nothing else.
- **Generated:** files a command writes (never written by hand).
- **Do not touch:** files the agent might be tempted to change, and why not.

Before listing the files, the card's writer searches for tests that cover **every** table, route or other list the card adds to
(`APP_TABLES`, `PROJECT_TABLES`, `ACCESS`, and the like) and lists them here, with what each needs. A test that enumerates the schema fails
on a new table it was not told about, and the agent is left to break the fence or stop.

## Requirements

Numbered and checkable. Exact names, types and signatures where they matter.

## Tests

The tests to add, verbatim, or the exact assertions an existing test must make. Say which must fail before the work and pass after.

A card for code that touches access or concurrency includes tests for how it could go wrong, not only for what it should do: a person
outside the project asking for something that exists, two people acting at once. A weaker model passed every test of the intended behaviour
and still leaked a draft; the writer of the card runs such probes against a reference build before the card is handed over.

## Out of scope

What not to build, even if it seems natural.

## Definition of done

- [ ] Each a command and its expected result, or a fact a reviewer can check in the diff.

## Hand-off

What the agent reports when done: the branch, the commit, the commands run and their output, anything it was unsure of.

## Questions

Empty until the agent has one.
```
