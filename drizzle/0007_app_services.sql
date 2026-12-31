CREATE TABLE app_releases (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket TEXT NOT NULL UNIQUE,
  family TEXT NOT NULL,
  job TEXT NOT NULL UNIQUE,
  session_id INTEGER NOT NULL,
  digest TEXT NOT NULL,
  spec TEXT NOT NULL,
  created INTEGER NOT NULL
) STRICT;
--> statement-breakpoint
CREATE INDEX app_lineage ON app_releases(session_id,digest);
--> statement-breakpoint
CREATE INDEX app_latest ON app_releases(family,seq);
--> statement-breakpoint
CREATE TABLE app_collections (
  family TEXT NOT NULL,
  name TEXT NOT NULL,
  revision INTEGER NOT NULL,
  records TEXT NOT NULL,
  updated INTEGER NOT NULL,
  PRIMARY KEY(family,name)
) STRICT;
