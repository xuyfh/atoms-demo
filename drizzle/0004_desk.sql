CREATE TABLE desk_heartbeat (
  owner TEXT PRIMARY KEY,
  seen INTEGER NOT NULL
) STRICT;
--> statement-breakpoint
CREATE TABLE desk_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner TEXT NOT NULL,
  invite TEXT UNIQUE,
  browser TEXT UNIQUE,
  expires INTEGER NOT NULL,
  CHECK ((invite IS NULL) <> (browser IS NULL))
) STRICT;
--> statement-breakpoint
CREATE TABLE desk_jobs (
  id TEXT PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES desk_sessions(id) ON DELETE CASCADE,
  phase TEXT NOT NULL CHECK (phase IN ('queued','reading','writing','checking','done','failed','cancelled')),
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  prompt TEXT,
  previous TEXT,
  variant TEXT NOT NULL CHECK (variant IN ('A','B')),
  html TEXT
) STRICT;
--> statement-breakpoint
CREATE TABLE desk_outputs (
  session_id INTEGER NOT NULL REFERENCES desk_sessions(id) ON DELETE CASCADE,
  digest TEXT NOT NULL,
  PRIMARY KEY (session_id, digest)
) STRICT;
