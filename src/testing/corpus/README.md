# The corpus

Real entries from public Astro sites and themes. [`src/entries/corpus.test.ts`](../../entries/corpus.test.ts) writes each back byte for byte
unedited, and edits it one field at a time (`DESIGN.md` §7.2). Taken on 2026-11-29, each source at one commit, with the owner's agreement to the
download.

- `files/<source>/` holds a source's entries at their own paths, with its licence file. Every file is byte for byte the source's: git converts no
  line break there (`.gitattributes`), and neither Prettier nor an editor rewrites it (`.prettierignore`, `.editorconfig`). A source's own folder
  named `data/` is one this repository would ignore, and `.gitignore` makes an exception for it here.
- [`sources.json`](sources.json) lists every file with its git blob SHA and size. The test holds each file to them, and refuses a file that is not
  listed.

## Sources and licences

The files under `files/` are their authors', under their own licences, and not under Plainwrite's. Before they were added, each licence file was
read at the commit below and kept beside the entries, and each README was searched for terms of its own for content.

| Source                                                                                    | Commit         | Licence    | Copyright, as the source says it             | Entries |
| ----------------------------------------------------------------------------------------- | -------------- | ---------- | -------------------------------------------- | ------- |
| [withastro/astro](https://github.com/withastro/astro) (`examples/`)                       | `d5af08b89ffd` | MIT        | © 2021 Fred K. Schott                        | 11      |
| [withastro/starlight](https://github.com/withastro/starlight)                             | `a1a9a184440b` | MIT        | © 2023 Astro contributors                    | 9       |
| [withastro/docs](https://github.com/withastro/docs)                                       | `bbd99cf1425b` | MIT        | © 2022 withastro                             | 10      |
| [satnaing/astro-paper](https://github.com/satnaing/astro-paper)                           | `217c4e3362aa` | MIT        | © 2023 Sat Naing                             | 10      |
| [arthelokyo/astrowind](https://github.com/arthelokyo/astrowind)                           | `14e1a691f805` | MIT        | © 2023 onWidget                              | 6       |
| [chrismwilliams/astro-theme-cactus](https://github.com/chrismwilliams/astro-theme-cactus) | `a6f7485cf89d` | MIT        | © 2022 Chris Williams                        | 9       |
| [saicaca/fuwari](https://github.com/saicaca/fuwari)                                       | `6d39b0dec412` | MIT        | © 2024 saicaca                               | 6       |
| [markhorn-dev/astro-nano](https://github.com/markhorn-dev/astro-nano)                     | `66aa017d6148` | MIT        | © 2024-2025 Mark Horn                        | 6       |
| [cworld1/astro-theme-pure](https://github.com/cworld1/astro-theme-pure)                   | `ed7d65b42433` | Apache-2.0 | its authors; the source has no `NOTICE` file | 7       |
| [radishzzz/astro-theme-retypeset](https://github.com/radishzzz/astro-theme-retypeset)     | `a636b6d393be` | MIT        | © 2025 radishzz                              | 6       |
| [zeon-studio/astroplate](https://github.com/zeon-studio/astroplate)                       | `501646d0fede` | MIT        | © 2023 - Present, Zeon Studio                | 9       |

Left out on purpose: the images of any source (Astroplate's README gives its images other terms; only text was taken), Retypeset's example
translations of literary works, and sample posts that read as one person's own articles rather than the theme's.

**Never here:** anything of the private sample site `sovereignfs/fjord-sample-ssg-astro`, or of a source whose licence has not been read.

## Adding an entry

Read the source's licence at the commit you take from, and its README for terms of its own for content. Ask before downloading. Copy the file
unchanged, with the licence file where the source is new, and add both to `sources.json` (`git hash-object <file>` gives the SHA) and the table
above. Then raise the count in the test.
