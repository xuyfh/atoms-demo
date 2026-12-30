CREATE TABLE IF NOT EXISTS data_collections (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL COLLATE NOCASE,
  updated INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE(project_id, name)
) STRICT;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS data_records (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  collection_id TEXT NOT NULL REFERENCES data_collections(id) ON DELETE CASCADE,
  payload TEXT NOT NULL,
  author TEXT NOT NULL,
  updated INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
) STRICT;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS data_records_order ON data_records(collection_id, seq DESC);
