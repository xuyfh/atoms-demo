CREATE TABLE IF NOT EXISTS live_batches (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  clock INTEGER NOT NULL,
  payload TEXT,
  object_key TEXT,
  bytes INTEGER NOT NULL,
  PRIMARY KEY(project_id,clock),
  CHECK ((payload IS NULL) <> (object_key IS NULL))
);
