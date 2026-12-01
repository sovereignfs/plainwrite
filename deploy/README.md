# Running Plainwrite with Docker

Copy `.env.example` to `.env` here, set the address and the two secrets, and start one of the three setups:

| Setup                   | Command                                                                 |
| ----------------------- | ----------------------------------------------------------------------- |
| sqld (the default)      | `docker compose up -d --build`                                          |
| A database file (small) | `docker compose -f compose.file.yaml up -d --build`                     |
| PostgreSQL              | `docker compose -f compose.yaml -f compose.postgres.yaml up -d --build` |

The app listens on this machine only, on `PLAINWRITE_PORT` (3008): put a reverse proxy with TLS in front of it, and set
`PLAINWRITE_URL` to the address people use. `scripts/deploy-check.sh` brings every setup up from nothing and checks each.

Back up the database: it holds accounts, projects and drafts. Published content lives in your sites' repositories.

## Updating

A release publishes `ghcr.io/sovereignfs/plainwrite` for amd64 and arm64, tagged `X.Y.Z`, `X.Y` and `latest`. Read the version's notes,
back up the database, then start that image in your setup, with the same `-f` arguments as before:

```bash
PLAINWRITE_IMAGE=ghcr.io/sovereignfs/plainwrite:X.Y.Z docker compose up -d --no-build
```

Give `PLAINWRITE_IMAGE` to later commands too: without it Compose uses the image built from source. If that is how you run it, update with
`git pull` and `docker compose up -d --build`. The server migrates its database as it starts, and migrations only go forward: to go back to
an earlier version, restore the backup.
