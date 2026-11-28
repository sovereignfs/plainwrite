# Running Plainwrite with Docker

Copy `.env.example` to `.env` here, set the address and the two secrets, and start one of the three setups:

| Setup                   | Command                                                                 |
| ----------------------- | ----------------------------------------------------------------------- |
| sqld (the default)      | `docker compose up -d --build`                                          |
| A database file (small) | `docker compose -f compose.file.yaml up -d --build`                     |
| PostgreSQL              | `docker compose -f compose.yaml -f compose.postgres.yaml up -d --build` |

The app listens on this machine only, on `PLAINWRITE_PORT` (3012): put a reverse proxy with TLS in front of it, and set
`PLAINWRITE_URL` to the address people use. `scripts/deploy-check.sh` brings every setup up from nothing and checks each.

Back up the database: it holds accounts, projects and drafts. Published content lives in your sites' repositories.
