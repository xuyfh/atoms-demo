CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;
--> statement-breakpoint
CREATE TABLE projects (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, version INTEGER NOT NULL,
 clock INTEGER NOT NULL DEFAULT 0, saved_clock INTEGER NOT NULL DEFAULT 0, draft_key TEXT NOT NULL,
 updated INTEGER NOT NULL, data_epoch INTEGER NOT NULL DEFAULT 0, member_epoch INTEGER NOT NULL DEFAULT 0,
 domain_epoch INTEGER NOT NULL DEFAULT 0, published_version INTEGER, published_at INTEGER
) STRICT;
--> statement-breakpoint
CREATE TABLE versions (
 project_id TEXT NOT NULL REFERENCES projects(id), version INTEGER NOT NULL, name TEXT NOT NULL,
 object_key TEXT NOT NULL, author_id TEXT NOT NULL REFERENCES users(id), updated INTEGER NOT NULL,
 PRIMARY KEY(project_id,version)
) STRICT;
--> statement-breakpoint
CREATE TABLE members (
 project_id TEXT NOT NULL REFERENCES projects(id), user_id TEXT NOT NULL REFERENCES users(id),
 role TEXT NOT NULL CHECK (role IN ('owner','editor','viewer')), seen INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(project_id,user_id)
) STRICT;
--> statement-breakpoint
CREATE UNIQUE INDEX one_owner ON members(project_id) WHERE role='owner';
--> statement-breakpoint
CREATE INDEX member_projects ON members(user_id);
--> statement-breakpoint
CREATE TABLE invites (
 id TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, project_id TEXT NOT NULL REFERENCES projects(id),
 role TEXT NOT NULL CHECK(role IN ('editor','viewer')), expires INTEGER NOT NULL
) STRICT;
--> statement-breakpoint
CREATE INDEX project_invites ON invites(project_id,expires);
