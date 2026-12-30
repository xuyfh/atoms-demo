ALTER TABLE desk_sessions ADD COLUMN trial INTEGER NOT NULL DEFAULT 0 CHECK(trial IN (0,1));
--> statement-breakpoint
CREATE TABLE desk_trials (
  owner TEXT PRIMARY KEY,
  issue_id TEXT NOT NULL
) STRICT;
--> statement-breakpoint
ALTER TABLE desk_jobs ADD COLUMN team INTEGER NOT NULL DEFAULT 0 CHECK(team IN (0,1));
--> statement-breakpoint
ALTER TABLE desk_jobs ADD COLUMN recipient TEXT;
--> statement-breakpoint
ALTER TABLE desk_jobs ADD COLUMN steps TEXT;
--> statement-breakpoint
ALTER TABLE desk_jobs ADD COLUMN parts INTEGER;
--> statement-breakpoint
ALTER TABLE desk_jobs ADD COLUMN digest TEXT;
--> statement-breakpoint
CREATE TABLE desk_parts (
  job TEXT NOT NULL REFERENCES desk_jobs(id) ON DELETE CASCADE,
  idx INTEGER NOT NULL CHECK(idx BETWEEN 0 AND 42),
  data TEXT NOT NULL,
  PRIMARY KEY(job,idx)
) STRICT;
