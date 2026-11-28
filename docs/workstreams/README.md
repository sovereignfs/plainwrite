# Workstreams

A **workstream** is an ordered run of epic tasks that together deliver one goal, with the decisions behind it settled, so that it can be picked up
and run leg by leg without the conversation that produced it. It is what an agent is handed when it is told to run a feature end to end.

| Layer                                      | Organises by   | Answers                                                   |
| ------------------------------------------ | -------------- | --------------------------------------------------------- |
| [`ROADMAP.md`](../../ROADMAP.md)           | shipping order | what is next, what is done                                |
| [`docs/epics/`](../epics/README.md)        | domain         | every task in one area: what it is, when it is done       |
| [`DESIGN.md`](../../DESIGN.md)             | behaviour      | what Plainwrite does, and the decisions behind it         |
| `docs/research/`                           | question       | what was found before deciding (from task 5.1)            |
| **`docs/workstreams/`**                    | **goal**       | **the ordered path to one capability**                    |

Epic task IDs stay the permanent identifiers: a workstream refers to them and never renumbers or restates them.

## What a workstream is not

- **Not a task spec.** Task detail stays in `docs/epics/`.
- **Not a design document.** Behaviour is `DESIGN.md`'s. A workstream records which decisions are locked.
- **Not a status tracker.** Status stays in `ROADMAP.md`'s rows and the epics' headings. A workstream's own status says only which leg it is on.

## Legs

A workstream is divided into **legs**: a few tasks that belong together, run in order, ending at a review gate.

- **Each task in a leg is still one branch and one draft PR**, as [the epics' conventions](../epics/README.md#conventions) say. A leg is not a
  reason to put two tasks in one PR.
- **A leg ends with its tasks merged** and its "Done when" true. The next leg starts from an up-to-date `develop`.
- **A leg may be a gate:** the next leg waits for an explicit decision from the owner, recorded in the workstream's changelog.
- **A leg may name a "Do not proceed if"** condition, checked before it starts. If it holds, stop and ask.
- **No version bumps inside a leg.** A release is its own task (10.4).
- **Finishing a task** is as for any task: marked done in its roadmap row and its epic, and the leg's row added to the workstream's changelog when
  the leg is done.

To run a leg, read the workstream (its decisions and the leg's detail), then each task's block in its epic, then the `DESIGN.md` sections it cites.
Nothing else should be needed.

## Index

| Workstream              | Goal                                                                                                      | Status     | Governs                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------- |
| [0001](0001-mvp.md)     | The MVP, 0.1.0: an Astro site's content written in forms and an editor, published to GitHub as one commit | 📋 Planned | `DESIGN.md`, epics 1–10 and 13  |

_Status key: ✅ Complete · ⏳ In progress · 📋 Planned · ⏸️ Paused · ❌ Stopped_
