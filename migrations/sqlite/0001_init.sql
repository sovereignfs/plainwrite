-- What the SDK needs the app to keep (docs/using-the-sdk.md §2), and nothing of the app's own yet: for a SQLite file and sqld.
-- The same tables as migrations/postgres; statements are separated as the runner reads them.
CREATE TABLE sv_sessions (
  id         text PRIMARY KEY,
  kind       text NOT NULL,
  sub        text,
  sid        text,
  data       text NOT NULL,
  expires_at integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX sv_sessions_sub ON sv_sessions (sub);
--> statement-breakpoint
CREATE INDEX sv_sessions_sid ON sv_sessions (sid);
--> statement-breakpoint
CREATE INDEX sv_sessions_expires ON sv_sessions (expires_at);
--> statement-breakpoint
-- A person's refresh token, sealed, and the lease that lets one copy of the app refresh it at a time (lib/stores.ts).
CREATE TABLE sv_tokens (
  sub         text PRIMARY KEY,
  sealed      text NOT NULL,
  fingerprint text NOT NULL,
  lease_until integer NOT NULL DEFAULT 0
);
